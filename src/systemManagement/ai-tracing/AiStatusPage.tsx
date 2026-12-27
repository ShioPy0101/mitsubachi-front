import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import { Button } from "../../components/Button";
import { AdminFrame, AdminSearch, QueryState } from "../components/AdminScaffold";
import { AiJobsTable } from "./AiJobsTable";
import { AiProcessingTabs } from "./AiProcessingTabs";
import { fetchAiJobs } from "./api";

const path = "/api/v1/system_admin/ai_collection_board";
const count = z.number().int().nonnegative();
const tokens = z.object({ input: count.nullable(), output: count.nullable() });
const reason = z.enum(["capacity", "window", "alone"]).nullable();
const fileCard = z.object({
  lane: z.string(),
  audio_job_id: z.number(),
  state: z.string(),
  error_code: z.string().nullable(),
  retry_count: count,
  next_attempt_at: z.string().nullable(),
  updated_at: z.string().nullable(),
  organization_id: z.number(),
  organization_name: z.string().nullable(),
  submission_id: z.string().nullable(),
  segment_count: count,
  estimated_input_tokens: count,
  decision: z
    .object({
      decision_id: z.string(),
      reason,
      waited_ms: count.nullable(),
      review_count: count.nullable(),
      dispatched_at: z.string(),
    })
    .nullable(),
  actual_tokens: tokens.extend({ requests: count.nullable() }).nullable().optional(),
});
const pool = z.object({
  provider: z.string().optional(),
  model: z.string().nullable(),
  model_pool: z.string().nullable().optional(),
  limits: z.record(z.string(), count),
  usage: z.record(z.string(), count),
  waiting_reason: z.string().nullable(),
  available_at: z.string().nullable(),
});
const quota = z.object({
  estimated_pending_input_tokens: count.nullable(),
  reported: z
    .object({
      observed_at: z.string().nullable(),
      stale: z.boolean(),
      pools: z.array(pool),
    })
    .nullable(),
});
const schema = z.object({
  data: z.object({
    generated_at: z.string(),
    lanes: z.record(z.string(), z.array(fileCard)),
    quota,
  }),
});
type FileCard = z.infer<typeof fileCard>;
type Pool = z.infer<typeof pool>;

// カンバンは進行中の状態だけ。終わったもの（完了・失敗・スキップ）は AI処理履歴に出る。
const activeLanes: { key: string; label: string; hint: string }[] = [
  {
    key: "queued",
    label: "集約待ち",
    hint: "文字起こしの完了と、同じメンバーの他の素材を待っています",
  },
  {
    key: "quota_wait",
    label: "利用枠待ち",
    hint: "利用枠の回復時刻まで待っています（試行回数は消費しません）",
  },
  {
    key: "retry_wait",
    label: "再試行待ち",
    hint: "失敗のあと、次回実行時刻まで待っています",
  },
  {
    key: "processing",
    label: "処理中",
    hint: "プールに保持中、または送信済みで結果を待っています",
  },
  { key: "applying", label: "反映中", hint: "結果を確定し、ファイルへ反映しています" },
];
const reasons: Record<string, string> = {
  capacity: "容量に達した",
  window: "最大待機時間に達した",
  alone: "単独で処理",
};
// カードでは短く（表・リクエスト単位では reasons を使う）
const shortReasons: Record<string, string> = {
  capacity: "容量",
  window: "待機上限",
  alone: "単独",
};
const errorCodes: Record<string, string> = {
  quota_waiting: "利用枠待ち",
  review_cancelled: "利用枠待ちを取り消し",
  review_provider_failed: "提供元の失敗・応答不能",
  review_no_segments: "補正対象の素材が0件",
  review_invalid: "Mitsubachiが結果を採用せず",
  review_source_unavailable: "素材を読み込めない",
  review_apply_failed: "反映に失敗",
  review_apply_rejected: "反映できない結果",
  review_prerequisite_failed: "文字起こし・要約が失敗",
  review_stale: "素材が変更され結果が古い",
  review_stalled: "30分進展なし",
  review_timeout: "処理が時間内に終わらなかった",
};
const quotaReasons: Record<string, string> = {
  provider: "提供元の上限",
  unavailable: "提供元の障害（503）で休止",
  rpm: "1分のリクエスト数",
  tpm: "1分の入力トークン数",
  rpd: "1日のリクエスト数",
  tpd: "1日の入力トークン数",
  neurons_per_day: "1日のNeuron数",
  concurrency: "同時実行数",
};
const modelPools: Record<string, string> = {
  text: "文章補正・命名",
  transcription: "文字起こし",
  decision: "駅名の選択",
};
const meters: { usage: string; limit: string; label: string }[] = [
  { usage: "minute_requests", limit: "rpm", label: "1分のリクエスト" },
  { usage: "minute_tokens", limit: "tpm", label: "1分の入力トークン" },
  { usage: "day_requests", limit: "rpd", label: "1日のリクエスト" },
  { usage: "day_tokens", limit: "tpd", label: "1日の入力トークン" },
];

function time(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

// カード用。日付込みの表記は title に出す。
function clock(value: string | null | undefined) {
  if (!value) return "—";
  return (
    <time dateTime={value} title={time(value)}>
      {new Date(value).toLocaleTimeString("ja-JP", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })}
    </time>
  );
}

function seconds(ms: number | null | undefined) {
  return ms == null ? "—" : `${(ms / 1000).toFixed(1)}秒`;
}

function number(value: number | null | undefined) {
  return value == null ? "—" : value.toLocaleString();
}

function actual(
  value: { input: number | null; output: number | null } | null | undefined,
) {
  return value?.input != null
    ? `${number(value.input)} / ${number(value.output)}`
    : "—";
}

function jobHref(id: number) {
  return `/system-admin/ai-jobs/${id}`;
}

function Meter({
  label,
  name,
  used,
  limit,
}: {
  label: string;
  name: string;
  used: number;
  limit: number;
}) {
  const ratio = limit > 0 ? Math.min(used / limit, 1) : 0;
  const level = ratio >= 0.9 ? "danger" : ratio >= 0.7 ? "warning" : "normal";
  return (
    <div className="board-meter">
      <div className="board-meter-label">
        <span>{label}</span>
        <span>
          {number(used)} / {number(limit)}
        </span>
      </div>
      <div
        className="progress-bar board-meter-bar"
        data-level={level}
        role="meter"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
      >
        <span style={{ width: `${Math.round(ratio * 100)}%` }} />
      </div>
    </div>
  );
}

function QuotaSection({ value }: { value: z.infer<typeof quota> }) {
  const reported = value.reported;
  return (
    <section className="board-section" aria-labelledby="board-quota">
      <div className="board-section-header">
        <h3 id="board-quota">利用枠</h3>
        <span className="board-muted">
          実績は Gateway の報告（{time(reported?.observed_at)}）
          {reported?.stale ? "・最新の報告が届いていません" : ""}
        </span>
      </div>
      <dl className="board-figures">
        <div>
          <dt>送信待ちの入力（推定）</dt>
          <dd>{number(value.estimated_pending_input_tokens)} トークン</dd>
        </div>
      </dl>
      {reported && reported.pools.length > 0 ? (
        <div className="board-pools">
          {reported.pools.map((row: Pool) => (
            <div className="board-pool" key={`${row.provider}/${row.model}`}>
              <div className="board-pool-header">
                <strong>
                  {row.model ?? "—"}
                  {row.model_pool ? (
                    <span className="board-muted">
                      {" "}
                      {modelPools[row.model_pool] ?? row.model_pool}
                    </span>
                  ) : null}
                </strong>
                {row.waiting_reason ? (
                  <span className="status-badge status-badge-warning">
                    待機中: {quotaReasons[row.waiting_reason] ?? row.waiting_reason}・
                    {time(row.available_at)} に回復
                  </span>
                ) : null}
              </div>
              {meters
                .filter(({ limit }) => row.limits[limit] !== undefined)
                .map(({ usage, limit, label }) => (
                  <Meter
                    key={limit}
                    label={label}
                    name={`${row.model ?? ""} ${label}`}
                    used={row.usage[usage] ?? 0}
                    limit={row.limits[limit]}
                  />
                ))}
            </div>
          ))}
        </div>
      ) : (
        <p className="board-muted">まだ Gateway の報告がありません。</p>
      )}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

// 利用枠の回復待ちを取り消す。完了した工程と素材は残り、利用者は後から再開できる。
function CancelQuotaWait({ jobId }: { jobId: number }) {
  const client = useQueryClient();
  const cancel = useMutation({
    mutationFn: () =>
      apiRequest(`${path}/jobs/${jobId}/cancel_quota_wait`, { method: "POST" }),
    onSettled: () =>
      void client.invalidateQueries({ queryKey: ["system-admin", "collection-board"] }),
  });
  return (
    <div className="board-card-actions">
      <Button
        type="button"
        variant="secondary"
        disabled={cancel.isPending}
        onClick={() => cancel.mutate()}
      >
        待機を取り消す
      </Button>
      {cancel.isError && (
        <span className="board-muted" role="status">
          取り消せませんでした
        </span>
      )}
    </div>
  );
}

function FileCardView({ card }: { card: FileCard }) {
  return (
    <li className="board-card">
      <div className="board-card-header">
        <Link to={jobHref(card.audio_job_id)} title="AI処理の詳細を開く">
          #{card.audio_job_id}
        </Link>
        <span className="board-card-org" title={card.organization_name ?? undefined}>
          {card.organization_name ?? `組織 ${card.organization_id}`}
        </span>
      </div>
      <dl className="board-fields">
        <Field label="アップロード">
          <span title={card.submission_id ?? undefined}>
            {card.submission_id?.slice(0, 8) ?? "—"}
          </span>
        </Field>
        <Field label="区間">{card.segment_count}</Field>
        <Field label="入力（推定）">{number(card.estimated_input_tokens)}</Field>
        {card.actual_tokens?.input != null && (
          <Field label="入力/出力">{actual(card.actual_tokens)}</Field>
        )}
        {card.next_attempt_at && (
          <Field label="次回実行">{clock(card.next_attempt_at)}</Field>
        )}
        {card.error_code && (
          <Field label="理由">{errorCodes[card.error_code] ?? card.error_code}</Field>
        )}
        {card.retry_count > 0 && <Field label="再試行">{card.retry_count} 回</Field>}
        {card.decision && (
          <>
            <Field label="直近の送信">{clock(card.decision.dispatched_at)}</Field>
            <Field label="送信理由">
              <span
                title={`${card.decision.reason ? reasons[card.decision.reason] : "—"}・最古の待機 ${seconds(card.decision.waited_ms)}`}
              >
                {card.decision.reason ? shortReasons[card.decision.reason] : "—"}
              </span>
            </Field>
            <Field label="同時送信">{card.decision.review_count ?? 1} 件</Field>
          </>
        )}
      </dl>
      {card.lane === "quota_wait" && <CancelQuotaWait jobId={card.audio_job_id} />}
    </li>
  );
}

function Kanban({ lanes }: { lanes: Record<string, FileCard[]> }) {
  const total = activeLanes.reduce(
    (sum, { key }) => sum + (lanes[key]?.length ?? 0),
    0,
  );
  return (
    <section className="board-section" aria-labelledby="board-active">
      <div className="board-section-header">
        <h3 id="board-active">文章補正の待ちと実行</h3>
        <span className="board-muted">{total} 件</span>
      </div>
      <div className="board-lanes-scroll">
        <div className="board-lanes" role="group" aria-label="文章補正のステータス">
          {activeLanes.map(({ key, label, hint }) => {
            const cards = lanes[key] ?? [];
            return (
              <section
                key={key}
                className="board-lane"
                data-empty={cards.length === 0 || undefined}
                aria-label={label}
              >
                <h3 title={hint}>
                  {label}
                  <span className="board-count">{cards.length}</span>
                </h3>
                {cards.length > 0 ? (
                  <ul>
                    {cards.map((card) => (
                      <FileCardView key={card.audio_job_id} card={card} />
                    ))}
                  </ul>
                ) : (
                  <p className="board-muted">なし</p>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// 文章補正より前の工程（分割・文字起こし）で動いているジョブ。
function ActiveJobs() {
  const [params] = useSearchParams();
  const filters = new URLSearchParams({ outcome: "active", sort: "oldest" });
  for (const key of ["organization_id", "submission_id"]) {
    const value = params.get(key);
    if (value) filters.set(key, value);
  }
  const query = useQuery({
    queryKey: ["system-admin", "ai-jobs", "active", filters.toString()],
    queryFn: ({ signal }) => fetchAiJobs(`?${filters}`, signal),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });
  return (
    <section className="board-section" aria-labelledby="active-jobs">
      <div className="board-section-header">
        <h3 id="active-jobs">処理中のジョブ</h3>
        <span className="board-muted">
          分割から反映まで、終わっていないもの（古い順）
        </span>
        {query.data && query.data.meta.total_count > query.data.data.length && (
          <Link to={`/system-admin/ai-jobs?outcome=active`}>
            全{number(query.data.meta.total_count)}件を見る
          </Link>
        )}
      </div>
      <QueryState query={query}>
        {({ data }) =>
          data.length ? (
            <AiJobsTable rows={data} />
          ) : (
            <p className="board-muted">処理中のジョブはありません。</p>
          )
        }
      </QueryState>
    </section>
  );
}

// いま動いているもの・待っているもの。操作は利用枠待ちの取り消しだけ。表示中だけ 30 秒ごとに更新し、
// タブが裏にある間や画面を閉じている間は取得しない。終わった処理は AI処理履歴で調べる。
export function AiStatusPage() {
  const [params] = useSearchParams();
  const filters = new URLSearchParams({ view: "files" });
  for (const key of ["organization_id", "submission_id"]) {
    const value = params.get(key);
    if (value) filters.set(key, value);
  }
  const query = useQuery({
    queryKey: ["system-admin", "collection-board", filters.toString()],
    queryFn: async () => schema.parse(await apiRequest(`${path}?${filters}`)).data,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  return (
    <AdminFrame title="AI処理状況">
      <AiProcessingTabs />
      <AdminSearch
        busy={query.isFetching}
        fields={[
          { name: "organization_id", label: "組織ID", type: "number" },
          { name: "submission_id", label: "アップロードID" },
        ]}
      />
      <div className="board-toolbar">
        <span className="board-muted" role="status">
          {query.data ? `${time(query.data.generated_at)} 時点` : ""}
        </span>
        <Button
          type="button"
          variant="ghost"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          更新
        </Button>
      </div>
      <div className="board-page">
        <ActiveJobs />
        <QueryState query={query}>
          {(data) => (
            <>
              <Kanban lanes={data.lanes} />
              <QuotaSection value={data.quota} />
            </>
          )}
        </QueryState>
      </div>
    </AdminFrame>
  );
}
