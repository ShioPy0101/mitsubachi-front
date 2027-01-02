import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import {
  AdminFrame,
  AdminSearch,
  PaginatedState,
  adminQueryString,
} from "../components/AdminScaffold";
import { formatCompactDateTime } from "../components/logFormat";
import { AiProcessingTabs } from "../ai-tracing/AiProcessingTabs";
import { readComputation } from "../ai-tracing/computation";
import { ComputationRecord } from "../ai-tracing/ComputationRecord";
import {
  events,
  failureClasses,
  failureReasons,
  failureSources,
  operations,
  missingReasons,
} from "../ai-tracing/labels";

const providerPost = z.object({
  destination: z.string(),
  sent_at: z.string(),
  gateway_request_id: z.string(),
  provider_request_id: z.string().optional(),
  status: z.number().nullable(),
});
const providerPostDetail = z.object({
  data: z.array(
    providerPost.extend({ body: z.unknown(), body_expired_at: z.string().nullish() }),
  ),
});

const event = z.object({
  id: z.number(),
  created_at: z.string(),
  organization_id: z.number().nullable(),
  actor_user_id: z.number().nullable(),
  audio_job_id: z.number().nullable(),
  analysis_id: z.number().nullable(),
  event: z.string(),
  operation: z.string(),
  details: z.record(z.string(), z.unknown()),
  provider_posts: z.array(providerPost).optional(),
});
const response = z.object({
  data: z.array(event),
  meta: z.object({
    current_page: z.number(),
    per_page: z.number(),
    total_count: z.number(),
    total_pages: z.number(),
  }),
});
// 音声処理の各段階の長さ（分割・送信バッチ・区間・ジョブの集計に付く）。
const audioLengths = z
  .object({
    material_kind: z.enum(["files", "comparison"]).optional(),
    source_duration_ms: z.number().optional(),
    material_ms: z.number().optional(),
    recognition_ms: z.number().optional(),
    logical_input_ms: z.number().optional(),
    gap_ms: z.number().optional(),
    sent_audio_ms: z.number().optional(),
    request_audio_ms: z.number().optional(),
    send_attempts: z.number().optional(),
    total_reduction_percent: z.number().optional(),
    material_to_recognition_reduction_percent: z.number().optional(),
  })
  .refine(
    ({ recognition_ms, logical_input_ms, sent_audio_ms }) =>
      recognition_ms !== undefined ||
      logical_input_ms !== undefined ||
      sent_audio_ms !== undefined,
  );

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}秒`;

function AudioLengthSummary({ lengths }: { lengths: z.infer<typeof audioLengths> }) {
  const input = lengths.logical_input_ms ?? lengths.recognition_ms;
  const reductions = [
    lengths.material_to_recognition_reduction_percent !== undefined &&
      `素材から −${lengths.material_to_recognition_reduction_percent}%`,
    lengths.total_reduction_percent !== undefined &&
      `元から −${lengths.total_reduction_percent}%`,
  ].filter(Boolean);
  const parts = [
    lengths.source_duration_ms !== undefined &&
      `元 ${seconds(lengths.source_duration_ms)}`,
    lengths.material_ms !== undefined &&
      `${lengths.material_kind === "comparison" ? "比較用区間" : "素材"} ${seconds(lengths.material_ms)}`,
    input !== undefined &&
      `AI入力 ${seconds(input)}${reductions.length ? `（${reductions.join("、")}）` : ""}`,
    !!lengths.gap_ms && `空白 ${seconds(lengths.gap_ms)}`,
    lengths.sent_audio_ms !== undefined &&
      `送信 ${seconds(lengths.sent_audio_ms)}${
        lengths.send_attempts !== undefined ? `（${lengths.send_attempts}回）` : ""
      }${
        lengths.request_audio_ms !== undefined &&
        lengths.request_audio_ms !== lengths.sent_audio_ms
          ? `（結合した要求全体 ${seconds(lengths.request_audio_ms)}）`
          : ""
      }`,
  ].filter(Boolean);
  return <div>{parts.join(" / ")}</div>;
}

const failureDetails = z.object({
  failure_source: z.enum(["mitsubachi", "gateway", "gemini", "workers_ai"]),
  failure_code: z.string(),
  model: z.string().optional(),
  provider_block_reason: z.string().optional(),
  failure_class: z
    .enum(Object.keys(failureClasses) as [keyof typeof failureClasses])
    .optional()
    .catch(undefined),
  provider_status: z.number().optional(),
  gateway_status: z.number().optional(),
  gateway_request_id: z.string().optional(),
  retry_attempt: z.number().optional(),
  retry_delay_seconds: z.number().optional(),
});
// Replaces whole provider and model names only, so identifiers that merely
// contain one (gemini_transcribe) are not cut in half.
function withoutProviderName(value: string) {
  return value
    .replace(/\bgemini_transcribe\b/gi, "クラウド文字起こし")
    .replace(/\bgemini(?:-[a-z0-9.]+)*\b/gi, "クラウド補正");
}

// Provider quotas are configured per environment in the Gateway deployment.
const gatewayLimitSettings: Record<string, string> = Object.fromEntries(
  [
    "quota_rpm",
    "quota_tpm",
    "quota_rpd",
    "quota_tpd",
    "quota_neurons_per_day",
    "quota_concurrency",
  ].map((code) => [code, "PROVIDER_LIMITS"]),
);

type FailureDetails = z.infer<typeof failureDetails>;
function InferenceFailureDetail({
  failure,
  limit,
}: {
  failure: FailureDetails;
  limit?: z.infer<typeof usageLimit>;
}) {
  const setting = gatewayLimitSettings[failure.failure_code];
  return (
    <>
      <strong>{failureReasons[failure.failure_code] ?? "解析に失敗"}</strong>
      {failure.failure_class && <div>区分 {failureClasses[failure.failure_class]}</div>}
      {failure.provider_block_reason && (
        <div>提供元の拒否理由 {failure.provider_block_reason}</div>
      )}
      {failure.model && <div>モデル {failure.model}</div>}
      {setting && <div>設定項目 {setting}</div>}
      {failure.failure_code === "development_limit" && (
        <div>開発用Gatewayの起動からの累計です。文字起こしとAI補正で共用します。</div>
      )}
      {limit && <UsageLimitDetail limit={limit} showTitle={false} />}
      {failure.retry_attempt !== undefined &&
        failure.retry_delay_seconds !== undefined && (
          <div>
            {failure.retry_delay_seconds}秒後に再試行（{failure.retry_attempt}回目）
          </div>
        )}
      {failure.provider_status !== undefined ? (
        <div>提供元 HTTP {failure.provider_status}</div>
      ) : null}
      {failure.gateway_status !== undefined ? (
        <div>Gateway HTTP {failure.gateway_status}</div>
      ) : null}
      {failure.gateway_request_id ? (
        <div>リクエストID {failure.gateway_request_id}</div>
      ) : null}
    </>
  );
}

const usageLimit = z.object({
  limit_scope: z.enum(["system", "organization", "membership"]),
  limit_period: z.enum(["daily", "monthly", "process"]),
  limit_unit: z.enum(["estimated_cost_micro_usd", "audio_ms", "request_count"]),
  limit_maximum: z.number(),
  limit_used: z.number().optional(),
  limit_requested: z.number(),
});

function usageLimitTitle(limit: z.infer<typeof usageLimit>) {
  const scope = {
    system: "システム全体",
    organization: "組織",
    membership: "ユーザー",
  }[limit.limit_scope];
  const period = { daily: "日次", monthly: "月次", process: "起動後の累計" }[
    limit.limit_period
  ];
  const measure = {
    estimated_cost_micro_usd: "費用",
    audio_ms: "音声時間",
    request_count: "リクエスト回数",
  }[limit.limit_unit];
  return `${scope}の${period}${measure}上限`;
}

function UsageLimitDetail({
  limit,
  showTitle = true,
}: {
  limit: z.infer<typeof usageLimit>;
  showTitle?: boolean;
}) {
  function amount(value: number) {
    switch (limit.limit_unit) {
      case "estimated_cost_micro_usd":
        return `${(value / 1_000_000).toLocaleString("ja-JP", { maximumFractionDigits: 6 })} USD`;
      case "audio_ms":
        return `${(value / 1000).toLocaleString("ja-JP", { maximumFractionDigits: 3 })}秒`;
      case "request_count":
        return `${value.toLocaleString("ja-JP")}回`;
    }
  }

  return (
    <>
      {showTitle && <strong>{usageLimitTitle(limit)}</strong>}
      <div>
        上限 {amount(limit.limit_maximum)}
        {limit.limit_used === undefined
          ? ""
          : ` · 計上済み ${amount(limit.limit_used)}`}
        {` · 今回の予約 ${amount(limit.limit_requested)}`}
      </div>
    </>
  );
}

function ProviderPostCell({
  path,
  posts,
}: {
  path: string;
  posts?: z.infer<typeof providerPost>[];
}) {
  const [expanded, setExpanded] = useState(false);
  const query = useQuery({
    queryKey: ["ai-audit-provider-posts", path],
    queryFn: async ({ signal }) =>
      providerPostDetail.parse(await apiRequest(path, { signal })).data,
    enabled: expanded,
    gcTime: 0,
  });
  if (!posts?.length) return "—";

  const statusLabel = (status: number | null) =>
    status === null ? "応答なし" : `HTTP ${status}`;
  const statuses = [...new Set(posts.map(({ status }) => statusLabel(status)))];
  return (
    <>
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {posts.length}件 · {statuses.join(" / ")}
      </button>
      {expanded && (
        <>
          {query.isPending && <p role="status">POSTの詳細を読み込み中</p>}
          {query.isError && (
            <p role="alert">
              POSTの詳細を読み込めませんでした。
              <button type="button" onClick={() => void query.refetch()}>
                再試行
              </button>
            </p>
          )}
          {query.data?.map((post, index) => (
            <div className="ai-audit-post" key={index}>
              <strong>
                POST {index + 1} · {statusLabel(post.status)}
              </strong>
              <div>{post.destination}</div>
              <div>
                送信時刻 <time dateTime={post.sent_at}>{post.sent_at}</time>
              </div>
              <div>GatewayリクエストID {post.gateway_request_id}</div>
              {post.provider_request_id && (
                <div>提供元リクエストID {post.provider_request_id}</div>
              )}
              {post.body_expired_at ? (
                <p>{missingReasons.expired}</p>
              ) : (
                <pre aria-label={`POST ${index + 1} の送信本文`} tabIndex={0}>
                  {JSON.stringify(post.body, null, 2)}
                </pre>
              )}
            </div>
          ))}
        </>
      )}
    </>
  );
}

const computationDetail = z.object({ computation_request: z.string().nullish() });

// 計算へ渡した内容には文字起こしが入る。開いたときだけ読み、その閲覧がサーバーに記録される。
function ComputationRequest({ path }: { path: string }) {
  const [expanded, setExpanded] = useState(false);
  const query = useQuery({
    queryKey: ["ai-audit-computation-request", path],
    queryFn: async ({ signal }) =>
      computationDetail.parse(await apiRequest(path, { signal })).computation_request ??
      null,
    enabled: expanded,
    gcTime: 0,
  });
  return (
    <div className="ai-audit-post">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        計算へ渡した内容
      </button>
      {expanded && query.isPending && <p role="status">内容を読み込み中</p>}
      {expanded && query.isError && (
        <p role="alert">
          内容を読み込めませんでした。
          <button type="button" onClick={() => void query.refetch()}>
            再試行
          </button>
        </p>
      )}
      {expanded && query.isSuccess && (
        <pre aria-label="計算へ渡した内容" tabIndex={0}>
          {query.data ?? missingReasons.expired}
        </pre>
      )}
    </div>
  );
}

function ComputationCell({
  path,
  details,
}: {
  path: string;
  details: Record<string, unknown>;
}) {
  const value = readComputation(details);
  if (!value) return null;
  return (
    <>
      <ComputationRecord value={value} />
      {typeof details.gateway_request_id === "string" && (
        <div>GatewayリクエストID {details.gateway_request_id}</div>
      )}
      {value.outcome === "failed" && (
        <div className="board-muted">失敗したため、計算の応答はありません</div>
      )}
      {details.request_saved === true ? (
        <ComputationRequest path={path} />
      ) : details.request_expired_at ? (
        <div className="board-muted">計算へ渡した内容：{missingReasons.expired}</div>
      ) : value.request_omitted ? (
        <div className="board-muted">計算へ渡した内容は大きいため保存していません</div>
      ) : null}
    </>
  );
}

export function AiAuditPage() {
  const [params] = useSearchParams();
  const filters = adminQueryString(params);
  const path = "/api/v1/system_admin/ai_audit_events";
  const query = useQuery({
    queryKey: ["ai-audit", filters],
    queryFn: async () => response.parse(await apiRequest(path + filters)),
  });

  return (
    <AdminFrame title="AI監査ログ">
      <AiProcessingTabs />
      <AdminSearch
        fields={[
          {
            name: "event",
            label: "結果",
            options: Object.entries(events).map(([value, label]) => ({ value, label })),
          },
          { name: "organization_id", label: "組織ID" },
          { name: "audio_job_id", label: "音声ジョブID" },
        ]}
      />
      <PaginatedState query={query}>
        {({ data }) => (
          <div
            className="admin-table-scroll"
            role="region"
            aria-label="AI監査ログ一覧"
            tabIndex={0}
          >
            <table className="admin-table">
              <caption>AI監査ログ一覧</caption>
              <thead>
                <tr>
                  <th scope="col" className="admin-table-compact">
                    発生日時
                  </th>
                  <th scope="col" className="admin-table-number">
                    組織ID
                  </th>
                  <th scope="col" className="admin-table-number">
                    ユーザーID
                  </th>
                  <th scope="col" className="admin-table-compact">
                    操作
                  </th>
                  <th>結果</th>
                  <th scope="col" className="admin-table-compact">
                    発生元
                  </th>
                  <th scope="col" className="admin-table-number">
                    ジョブID
                  </th>
                  <th scope="col" className="admin-table-number">
                    解析ID
                  </th>
                  <th>外部APIへのPOST</th>
                  <th>詳細</th>
                </tr>
              </thead>
              <tbody>
                {data.map((row) => {
                  const failure = failureDetails.safeParse(row.details);
                  const configuredLimit = usageLimit.safeParse(row.details);
                  const budgetRejection =
                    configuredLimit.success ||
                    (!failure.success &&
                      (row.event === "usage_rejected" ||
                        row.details.reason === "analysis_limit"));
                  const rejectionLabel =
                    row.event === "usage_rejected" || budgetRejection
                      ? failure.success
                        ? (failureReasons[failure.data.failure_code] ??
                          "使用量上限（種類未記録）")
                        : configuredLimit.success
                          ? usageLimitTitle(configuredLimit.data)
                          : "使用量上限（種類未記録）"
                      : undefined;
                  return (
                    <tr key={row.id}>
                      <td>{formatCompactDateTime(row.created_at)}</td>
                      <td className="admin-table-number">
                        {row.organization_id ?? "—"}
                      </td>
                      <td className="admin-table-number">{row.actor_user_id ?? "—"}</td>
                      <td>
                        {operations[row.operation] ??
                          withoutProviderName(row.operation)}
                      </td>
                      <td>
                        {rejectionLabel ??
                          events[row.event] ??
                          withoutProviderName(row.event)}
                      </td>
                      <td>
                        {failure.success
                          ? failureSources[failure.data.failure_source]
                          : row.event === "computation"
                            ? "AI Gateway"
                            : typeof row.details.execution_mode === "string"
                              ? "ブラウザ"
                              : budgetRejection
                                ? "Mitsubachi"
                                : row.event === "failed"
                                  ? "未記録"
                                  : "—"}
                      </td>
                      <td className="admin-table-number">
                        {row.audio_job_id ? (
                          <Link to={`/system-admin/ai-jobs/${row.audio_job_id}`}>
                            {row.audio_job_id}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="admin-table-number">{row.analysis_id ?? "—"}</td>
                      <td>
                        <ProviderPostCell
                          path={`${path}/${row.id}`}
                          posts={row.provider_posts}
                        />
                      </td>
                      <td>
                        {!failure.success && typeof row.details.model === "string" && (
                          <div>モデル {row.details.model}</div>
                        )}
                        {(() => {
                          const lengths = audioLengths.safeParse(row.details);
                          return lengths.success ? (
                            <AudioLengthSummary lengths={lengths.data} />
                          ) : null;
                        })()}
                        {row.event === "computation" && readComputation(row.details) ? (
                          <ComputationCell
                            path={`${path}/${row.id}`}
                            details={row.details}
                          />
                        ) : failure.success ? (
                          <InferenceFailureDetail
                            failure={failure.data}
                            limit={
                              configuredLimit.success ? configuredLimit.data : undefined
                            }
                          />
                        ) : configuredLimit.success ? (
                          <UsageLimitDetail limit={configuredLimit.data} />
                        ) : budgetRejection ? (
                          "拒否時の上限種別は未記録です"
                        ) : Object.keys(row.details).length ? (
                          <details>
                            <summary>詳細</summary>
                            <pre>
                              {withoutProviderName(
                                // モデル名は上に実名で表示している
                                JSON.stringify(
                                  { ...row.details, model: undefined },
                                  null,
                                  2,
                                ),
                              )}
                            </pre>
                          </details>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </PaginatedState>
    </AdminFrame>
  );
}
