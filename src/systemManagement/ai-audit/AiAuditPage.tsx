import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import {
  AdminFrame,
  AdminSearch,
  PaginatedState,
  adminQueryString,
} from "../components/AdminScaffold";
import { formatCompactDateTime } from "../components/logFormat";

const providerPost = z.object({
  destination: z.string(),
  sent_at: z.string(),
  gateway_request_id: z.string(),
  provider_request_id: z.string().optional(),
  status: z.number().nullable(),
});
const providerPostDetail = z.object({
  data: z.array(providerPost.extend({ body: z.unknown() })),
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
const events: Record<string, string> = {
  queued: "受付",
  claimed: "実行開始",
  saved: "端末の結果を保存",
  provider_post: "外部API送信",
  stage_saved: "補正結果を保存",
  dispatched: "まとめて送信",
  completed: "完了",
  failed: "失敗",
  retry_scheduled: "再試行待ち",
  quota_wait: "利用枠の回復待ち",
  quota_waiting: "利用枠の回復待ち",
  quota_wait_cancelled: "利用枠待ちを取り消し",
  interrupted: "異常中断",
  usage_rejected: "使用量上限で拒否",
  settings_updated: "設定変更",
  policy_migrated: "AI利用ポリシーへ移行",
  policy_created: "ポリシーを追加",
  policy_updated: "ポリシーを変更",
  policy_deleted: "ポリシーを削除",
  policy_default_changed: "標準ポリシーを変更",
  policy_assigned: "所属ポリシーを変更",
  system_settings_updated: "共通設定を変更",
  audio_metrics: "音声長の集計",
};
const operations: Record<string, string> = {
  split: "音声分割",
  transcription: "クラウド文字起こし",
  browser_transcription: "ブラウザ文字起こし",
  summary: "クラウド補正・要約",
  collection_review: "全体補正",
  quota_wait: "利用枠待ち",
  tenant_settings: "組織設定",
  gateway_settings: "AI Gateway設定",
  devkit_gateway_settings: "開発用Gateway設定",
  membership_settings: "ユーザー設定",
  ai_usage_policy: "AI利用ポリシー",
  ai_system_settings: "AI共通設定",
};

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

const failureSources = {
  mitsubachi: "Mitsubachi",
  gateway: "AI Gateway",
  gemini: "Gemini",
  workers_ai: "Cloudflare Workers AI",
} as const;
// 停止させた側。HTTP ステータスや失敗コードとは別に記録される。
const failureClasses = {
  provider_error: "提供元の障害",
  provider_quota: "提供元の利用枠",
  network: "通信障害",
  provider_contract: "提供元の応答が API の形式に反する",
  provider_rejected: "提供元が内容を拒否",
  rejected: "Mitsubachi が結果を採用しなかった",
  apply_failed: "結果を反映できなかった",
  stale: "元データの変更で結果が古くなった",
  stalled: "待つ理由がないまま進展なし",
  timeout: "処理が時間内に終わらなかった",
  prerequisite: "前段の処理の失敗",
  internal: "Mitsubachi 内部の障害",
} as const;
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
const failureReasons: Record<string, string> = {
  prepare_failed: "解析の準備に失敗",
  save_failed: "解析結果の保存に失敗",
  connection_failed: "Gatewayに接続できませんでした",
  invalid_response: "Gatewayからの応答を読み取れませんでした",
  gateway_http_error: "GatewayからHTTPエラーが返りました",
  usage_limit: "Gatewayの使用量上限（種類未記録）",
  development_limit: "開発用Gatewayのリクエスト回数上限",
  gateway_settings_unavailable: "Gatewayの上限設定を取得できませんでした",
  development_settings_unavailable: "開発用Gatewayの上限設定を取得できませんでした",
  invalid_development_signature: "開発用Gatewayが上限値の署名を確認できませんでした",
  gateway_monthly_cost: "Gatewayの月額費用上限",
  gateway_daily_gemini_calls: "Gatewayのクラウド補正・要約の日次呼び出し回数上限",
  gateway_daily_audio: "Gatewayの日次音声時間上限",
  gateway_rate: "Gatewayの毎分リクエスト数上限",
  gateway_concurrency: "Gatewayの同時実行数上限",
  gateway_duplicate_request: "Gatewayで処理中のリクエストと重複",
  provider_limit: "提供元のリクエスト制限",
  provider_rpm_limit: "提供元の毎分リクエスト数上限（RPM）",
  provider_error: "提供元で推論処理に失敗",
  provider_invalid_request: "提供元がリクエスト内容を拒否",
  invalid_provider_response: "提供元の応答が必要な形式を満たしませんでした",
  provider_output_truncated: "提供元の出力上限に達し、補正結果が途中で切れました",
  provider_invalid_json: "提供元の補正結果をJSONとして読み取れませんでした",
  provider_invalid_review_items: "提供元の補正結果が必要な形式ではありませんでした",
  gateway_authentication_failed: "Gatewayの送信元IPまたは認証設定を確認してください",
  meter_unavailable: "Gatewayの利用制限を確認できませんでした",
  inference_paused: "Gatewayの実行設定で推論が停止しています",
  review_source_unavailable: "全体補正の対象区間を取得できませんでした",
  review_prerequisite_failed:
    "文字起こしまたは要約が失敗したため全体補正を実行できませんでした",
  review_stale: "補正後に素材が変更されたため、古い結果を反映しませんでした",
  review_cancelled: "利用枠の回復待ちを取り消しました（失敗ではありません）",
  quota_wait_cancelled: "利用枠の回復待ちを取り消しました（失敗ではありません）",
  review_stalled: "待機理由がないまま30分以上進展がなかったため全体補正を止めました",
  ambiguous_transcription:
    "時刻のない文字をどの素材に含めるか決められないため、文字起こしをやり直します",
  distribute_failed: "文字起こしの結果を素材に振り分けられませんでした",
  quota_unavailable: "提供元の障害で全モデルが休止中のため待機しています",
  incomplete_transcription:
    "文字起こしの単語の時刻を素材に対応付けられませんでした（同じ音声は再送しません）",
  provider_incomplete_transcription: "提供元の文字起こし応答が不完全でした",
  provider_missing_timestamps: "提供元の文字起こしに単語の時刻がありませんでした",
  provider_invalid_timestamps: "提供元の文字起こしの単語の時刻が不正でした",
  invalid_batch: "文字起こしバッチの構成が不正でした",
  analysis_permit_failed: "文字起こしの実行許可を確認できませんでした",
  gateway_batch_above_quota: "1回の文字起こしが利用枠に収まらないため短く組み直します",
  review_invalid: "全体補正の区間または本文が検証条件を満たしませんでした",
  review_checkpoint_failed: "全体補正の結果を保存できませんでした",
  review_apply_rejected: "全体補正の反映条件を満たしませんでした",
  review_apply_failed: "全体補正の結果を反映できませんでした",
  review_timeout: "全体補正が時間内に完了しませんでした",
  provider_safety_block: "提供元の安全性チェックで停止",
  provider_timeout: "提供元の応答がタイムアウト",
  provider_unreachable: "提供元から応答がありませんでした",
  quota_rpm: "1分のリクエスト数（RPM）の利用枠で待機",
  quota_tpm: "1分の入力トークン数（TPM）の利用枠で待機",
  quota_rpd: "1日のリクエスト数（RPD）の利用枠で待機",
  quota_tpd: "1日の入力トークン数（TPD）の利用枠で待機",
  quota_neurons_per_day: "1日のNeuron数の利用枠で待機",
  quota_concurrency: "同時実行数の利用枠で待機",
  quota_provider: "提供元が返した利用枠の上限で待機",
  quota_not_configured:
    "Gatewayにこのモデルの利用枠が設定されていません（PROVIDER_LIMITS）",
  quota_request_too_large: "1回の要求が利用枠に収まりません",
  provider_quota_exhausted: "提供元の利用枠が上限に達しました（回復後に自動再開）",
  provider_quota_disabled:
    "提供元でこのモデルの利用枠が0です（プロジェクトの設定を確認してください）",
};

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
              <pre aria-label={`POST ${index + 1} の送信本文`} tabIndex={0}>
                {JSON.stringify(post.body, null, 2)}
              </pre>
            </div>
          ))}
        </>
      )}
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
                          : typeof row.details.execution_mode === "string"
                            ? "ブラウザ"
                            : budgetRejection
                              ? "Mitsubachi"
                              : row.event === "failed"
                                ? "未記録"
                                : "—"}
                      </td>
                      <td className="admin-table-number">{row.audio_job_id ?? "—"}</td>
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
                        {failure.success ? (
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
