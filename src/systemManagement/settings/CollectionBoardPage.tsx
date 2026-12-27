import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import { Button } from "../../components/Button";
import { AdminFrame, AdminSearch, QueryState } from "../components/AdminScaffold";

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
const requestCard = z.object({
  decision_id: z.string(),
  dispatched_at: z.string(),
  reason,
  waited_ms: count.nullable(),
  organization_id: z.number().nullable(),
  review_count: count,
  submission_count: count,
  segment_count: count.nullable(),
  estimated_input_tokens: count,
  actual_tokens: tokens.nullable(),
  gateway_request_ids: z.array(z.string()),
  reviews: z.array(
    z.object({
      audio_job_id: z.number(),
      saved: z.boolean(),
      state: z.string().nullable(),
    }),
  ),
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
  data: z.union([
    z.object({
      view: z.literal("files"),
      generated_at: z.string(),
      lanes: z.record(z.string(), z.array(fileCard)),
      quota,
    }),
    z.object({
      view: z.literal("requests"),
      generated_at: z.string(),
      requests: z.array(requestCard),
      quota,
    }),
  ]),
});
type FileCard = z.infer<typeof fileCard>;
type RequestCard = z.infer<typeof requestCard>;
type Pool = z.infer<typeof pool>;

// カンバンは進行中の状態だけ。終わったもの（完了・失敗・スキップ）は下の履歴の表に出す。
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

function auditHref(id: number) {
  return `/system-admin/ai-audit-logs?audio_job_id=${id}`;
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
        <Link to={auditHref(card.audio_job_id)} title="監査ログを開く">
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
        <h3 id="board-active">進行中</h3>
        <span className="board-muted">{total} 件</span>
      </div>
      <div className="board-lanes-scroll">
        <div className="board-lanes" role="group" aria-label="進行中のステータス">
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

const historyResults = [
  { value: "", label: "すべて" },
  { value: "succeeded", label: "完了" },
  { value: "failed", label: "失敗" },
  { value: "skipped", label: "スキップ" },
];

// 列ではなく状態からスキップを見分ける。Rails の更新が後になっても、
// 以前の API が失敗の列に入れて返すスキップを失敗と表示しないため。
function historyResult(row: FileCard) {
  return row.state === "skipped" ? "skipped" : row.lane;
}

// 利用枠待ちの取り消しは失敗の列に届くが、失敗とは表示しない。
function historyBadge(row: FileCard) {
  const result = historyResult(row);
  if (result === "skipped") return { label: "スキップ", className: "" };
  if (result !== "failed") return { label: "完了", className: " board-badge-done" };
  return row.error_code === "review_cancelled"
    ? { label: "取り消し", className: " board-badge-done" }
    : { label: "失敗", className: " board-badge-failed" };
}

// 表示中の履歴の内訳。件数のない結果は省く。
function historyBreakdown(rows: FileCard[]) {
  const labels = rows.map((row) => historyBadge(row).label);
  return ["完了", "失敗", "取り消し", "スキップ"]
    .map((label) => ({ label, total: labels.filter((it) => it === label).length }))
    .filter(({ total }) => total > 0)
    .map(({ label, total }) => `${label} ${total}`)
    .join("・");
}

function History({ lanes }: { lanes: Record<string, FileCard[]> }) {
  const [result, setResult] = useState("");
  const [organization, setOrganization] = useState("");
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const rows = [
    ...(lanes.succeeded ?? []),
    ...(lanes.failed ?? []),
    ...(lanes.skipped ?? []),
  ].sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
  const organizations = [
    ...new Map(
      rows.map((row) => [row.organization_id, row.organization_name]),
    ).entries(),
  ];
  const codes = [
    ...new Set(rows.flatMap((row) => (row.error_code ? [row.error_code] : []))),
  ];
  const term = keyword.trim();
  const visible = rows.filter(
    (row) =>
      (!result || historyResult(row) === result) &&
      (!organization || String(row.organization_id) === organization) &&
      (!error || row.error_code === error) &&
      (!term ||
        String(row.audio_job_id) === term ||
        (row.submission_id ?? "").startsWith(term)),
  );
  const breakdown = historyBreakdown(visible);
  return (
    <section className="board-section" aria-labelledby="board-history">
      <div className="board-section-header">
        <h3 id="board-history">完了・失敗・スキップの履歴</h3>
        <span className="board-muted">
          直近の完了・失敗・スキップ（それぞれ上限 30 件）
        </span>
      </div>
      <div className="board-history-filters" role="group" aria-label="履歴の絞り込み">
        <label className="field">
          <span>結果</span>
          <select value={result} onChange={(event) => setResult(event.target.value)}>
            {historyResults.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>組織</span>
          <select
            value={organization}
            onChange={(event) => setOrganization(event.target.value)}
          >
            <option value="">すべて</option>
            {organizations.map(([id, name]) => (
              <option key={id} value={id}>
                {name ?? `組織 ${id}`}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>理由</span>
          <select value={error} onChange={(event) => setError(event.target.value)}>
            <option value="">すべて</option>
            {codes.map((code) => (
              <option key={code} value={code}>
                {errorCodes[code] ?? code}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>音声ジョブID・アップロードID</span>
          <input value={keyword} onChange={(event) => setKeyword(event.target.value)} />
        </label>
        <span className="board-muted" role="status">
          {visible.length} / {rows.length} 件{breakdown && `（${breakdown}）`}
        </span>
      </div>
      <div className="admin-table-scroll board-history-scroll">
        <table className="admin-table board-history-table">
          <thead>
            <tr>
              <th scope="col">終了</th>
              <th scope="col">結果</th>
              <th scope="col">音声ジョブ</th>
              <th scope="col">組織</th>
              <th scope="col">アップロード</th>
              <th scope="col">区間</th>
              <th scope="col">理由</th>
              <th scope="col">再試行</th>
              <th scope="col">入力/出力</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={9} className="board-muted">
                  該当する履歴はありません
                </td>
              </tr>
            ) : (
              visible.map((row) => {
                const badge = historyBadge(row);
                return (
                  <tr key={row.audio_job_id}>
                    <td className="admin-table-compact">{time(row.updated_at)}</td>
                    <td className="admin-table-compact">
                      <span className={`status-badge${badge.className}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="admin-table-number">
                      <Link to={auditHref(row.audio_job_id)}>#{row.audio_job_id}</Link>
                    </td>
                    <td
                      className="board-history-org"
                      title={row.organization_name ?? undefined}
                    >
                      {row.organization_name ?? row.organization_id}
                    </td>
                    <td
                      className="admin-table-compact"
                      title={row.submission_id ?? undefined}
                    >
                      {row.submission_id?.slice(0, 8) ?? "—"}
                    </td>
                    <td className="admin-table-number">{row.segment_count}</td>
                    <td>
                      {row.error_code
                        ? (errorCodes[row.error_code] ?? row.error_code)
                        : "—"}
                    </td>
                    <td className="admin-table-number">{row.retry_count}</td>
                    <td className="admin-table-number">{actual(row.actual_tokens)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Requests({ requests }: { requests: RequestCard[] }) {
  return (
    <section className="board-section" aria-labelledby="board-requests">
      <div className="board-section-header">
        <h3 id="board-requests">AIリクエスト</h3>
        <span className="board-muted">
          1行が1回のAIリクエスト。同じメンバーの複数のアップロードの素材がまとめられることがあります
        </span>
      </div>
      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">送信</th>
              <th scope="col">送信理由</th>
              <th scope="col">最古の待機</th>
              <th scope="col">素材</th>
              <th scope="col">アップロード</th>
              <th scope="col">区間</th>
              <th scope="col">入力（推定）</th>
              <th scope="col">入力/出力</th>
              <th scope="col">結果</th>
            </tr>
          </thead>
          <tbody>
            {requests.length === 0 ? (
              <tr>
                <td colSpan={9} className="board-muted">
                  直近24時間のリクエストはありません
                </td>
              </tr>
            ) : (
              requests.map((card) => (
                <tr key={card.decision_id}>
                  <td className="admin-table-compact">{time(card.dispatched_at)}</td>
                  <td className="admin-table-compact">
                    {card.reason ? reasons[card.reason] : "—"}
                  </td>
                  <td className="admin-table-number">{seconds(card.waited_ms)}</td>
                  <td className="admin-table-number">{card.review_count}</td>
                  <td className="admin-table-number">{card.submission_count}</td>
                  <td className="admin-table-number">{card.segment_count ?? "—"}</td>
                  <td className="admin-table-number">
                    {number(card.estimated_input_tokens)}
                  </td>
                  <td className="admin-table-number">{actual(card.actual_tokens)}</td>
                  <td>
                    <ul className="board-request-reviews">
                      {card.reviews.map((review) => (
                        <li key={review.audio_job_id}>
                          <Link to={auditHref(review.audio_job_id)}>
                            #{review.audio_job_id}
                          </Link>
                          {review.saved ? " 保存済み" : " 未保存"}
                          {review.state ? `（${review.state}）` : ""}
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// 全体補正の処理状況。操作は利用枠待ちの取り消しだけ。表示中だけ 30 秒ごとに更新し、
// タブが裏にある間や画面を閉じている間は取得しない。
export function CollectionBoardPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get("view") === "requests" ? "requests" : "files";
  const filters = new URLSearchParams();
  filters.set("view", view);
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
  const switchView = (next: string) => {
    const updated = new URLSearchParams(params);
    if (next === "requests") updated.set("view", next);
    else updated.delete("view");
    setParams(updated, { replace: true });
  };

  return (
    <AdminFrame title="全体補正の処理状況">
      <AdminSearch
        busy={query.isFetching}
        fields={[
          { name: "organization_id", label: "組織ID", type: "number" },
          { name: "submission_id", label: "アップロードID" },
        ]}
      />
      <div className="board-toolbar">
        <div className="board-view-switch" role="group" aria-label="表示単位">
          <Button
            type="button"
            variant={view === "files" ? "secondary" : "ghost"}
            aria-pressed={view === "files"}
            onClick={() => switchView("files")}
          >
            ファイル単位
          </Button>
          <Button
            type="button"
            variant={view === "requests" ? "secondary" : "ghost"}
            aria-pressed={view === "requests"}
            onClick={() => switchView("requests")}
          >
            リクエスト単位
          </Button>
        </div>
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
      <QueryState query={query}>
        {(data) => (
          <div className="board-page">
            <QuotaSection value={data.quota} />
            {data.view === "files" ? (
              <>
                <Kanban lanes={data.lanes} />
                <History lanes={data.lanes} />
              </>
            ) : (
              <Requests requests={data.requests} />
            )}
          </div>
        )}
      </QueryState>
    </AdminFrame>
  );
}
