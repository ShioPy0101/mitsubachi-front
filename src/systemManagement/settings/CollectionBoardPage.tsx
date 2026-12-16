import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import { AdminFrame, QueryState } from "../components/AdminScaffold";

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
const quota = z.object({
  estimated_pending_input_tokens: count.nullable(),
  reported: z
    .object({
      observed_at: z.string().nullable(),
      stale: z.boolean(),
      pools: z.array(
        z.object({
          model: z.string().nullable(),
          limits: z.record(z.string(), count),
          usage: z.record(z.string(), count),
          waiting_reason: z.string().nullable(),
          available_at: z.string().nullable(),
        }),
      ),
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

const lanes: [string, string, string][] = [
  ["queued", "集約待ち", "文字起こしの完了と、同じメンバーの他の素材を待っています"],
  [
    "quota_wait",
    "利用枠待ち",
    "利用枠の回復時刻まで待っています（試行回数は消費しません）",
  ],
  ["retry_wait", "再試行待ち", "失敗のあと、次回実行時刻まで待っています"],
  ["processing", "処理中", "プールに保持中、または送信済みで結果を待っています"],
  ["applying", "反映中", "結果を確定し、ファイルへ反映しています"],
  ["succeeded", "完了", "直近の完了（件数に上限あり）"],
  ["failed", "失敗", "直近の失敗（件数に上限あり）"],
];
const reasons: Record<string, string> = {
  capacity: "容量に達した",
  window: "最大待機時間に達した",
  alone: "単独で処理",
};
const errorCodes: Record<string, string> = {
  quota_waiting: "利用枠待ち",
  review_provider_failed: "AIの応答が不正・失敗",
  review_invalid: "結果の検証に失敗",
  review_source_unavailable: "素材を読み込めない",
  review_apply_failed: "反映に失敗",
  review_apply_rejected: "反映できない結果",
};

function time(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("ja-JP", {
    dateStyle: "short",
    timeStyle: "medium",
  });
}

function seconds(ms: number | null | undefined) {
  return ms == null ? "—" : `${(ms / 1000).toFixed(1)}秒`;
}

function auditLink(id: number) {
  return <Link to={`/system-admin/ai-audit-logs?audio_job_id=${id}`}>監査ログ</Link>;
}

function FileCardView({ card }: { card: FileCard }) {
  return (
    <li className="board-card">
      <div className="board-card-title">
        音声ジョブ {card.audio_job_id} {auditLink(card.audio_job_id)}
      </div>
      <dl>
        <dt>組織</dt>
        <dd>{card.organization_name ?? card.organization_id}</dd>
        <dt>アップロード</dt>
        <dd title={card.submission_id ?? undefined}>
          {card.submission_id?.slice(0, 8) ?? "—"}
        </dd>
        <dt>区間</dt>
        <dd>{card.segment_count}</dd>
        <dt>推定入力</dt>
        <dd>{card.estimated_input_tokens.toLocaleString()} トークン</dd>
        {card.actual_tokens?.input != null && (
          <>
            <dt>実績</dt>
            <dd>
              入力 {card.actual_tokens.input.toLocaleString()} / 出力{" "}
              {(card.actual_tokens.output ?? 0).toLocaleString()}
            </dd>
          </>
        )}
        {card.next_attempt_at && (
          <>
            <dt>次回実行</dt>
            <dd>{time(card.next_attempt_at)}</dd>
          </>
        )}
        {card.error_code && (
          <>
            <dt>理由</dt>
            <dd>{errorCodes[card.error_code] ?? card.error_code}</dd>
          </>
        )}
        {card.retry_count > 0 && (
          <>
            <dt>再試行</dt>
            <dd>{card.retry_count} 回</dd>
          </>
        )}
        {card.decision && (
          <>
            <dt>直近の送信</dt>
            <dd>
              {time(card.decision.dispatched_at)}（
              {card.decision.reason ? reasons[card.decision.reason] : "—"}・待機
              {seconds(card.decision.waited_ms)}・{card.decision.review_count ?? 1}件）
            </dd>
          </>
        )}
      </dl>
    </li>
  );
}

function RequestRow({ card }: { card: RequestCard }) {
  return (
    <tr>
      <td>{time(card.dispatched_at)}</td>
      <td>{card.reason ? reasons[card.reason] : "—"}</td>
      <td className="admin-table-number">{seconds(card.waited_ms)}</td>
      <td className="admin-table-number">{card.review_count}</td>
      <td className="admin-table-number">{card.submission_count}</td>
      <td className="admin-table-number">{card.segment_count ?? "—"}</td>
      <td className="admin-table-number">
        {card.estimated_input_tokens.toLocaleString()}
      </td>
      <td className="admin-table-number">
        {card.actual_tokens?.input != null
          ? `${card.actual_tokens.input.toLocaleString()} / ${(card.actual_tokens.output ?? 0).toLocaleString()}`
          : "—"}
      </td>
      <td>
        <ul className="board-request-reviews">
          {card.reviews.map((review) => (
            <li key={review.audio_job_id}>
              {review.audio_job_id}：{review.saved ? "保存済み" : "未保存"}
              {review.state && `（${review.state}）`} {auditLink(review.audio_job_id)}
            </li>
          ))}
        </ul>
      </td>
    </tr>
  );
}

function Quota({ value }: { value: z.infer<typeof quota> }) {
  const pools = value.reported?.pools ?? [];
  return (
    <section aria-label="利用枠" className="board-quota">
      {value.estimated_pending_input_tokens != null && (
        <p>
          送信待ちの推定入力: {value.estimated_pending_input_tokens.toLocaleString()}{" "}
          トークン（文字起こしの長さからの推定）
        </p>
      )}
      <p>
        実績（Gateway の報告 {time(value.reported?.observed_at)}
        {value.reported?.stale ? "・最新の報告が届いていません" : ""}）:
      </p>
      <ul>
        {pools.map((pool) => (
          <li key={pool.model ?? ""}>
            {pool.model}: 1分 {pool.usage.minute_requests ?? 0}/{pool.limits.rpm ?? "—"}{" "}
            件・1日 {pool.usage.day_requests ?? 0}/{pool.limits.rpd ?? "—"} 件
            {pool.waiting_reason &&
              `・待機中（${pool.waiting_reason}、${time(pool.available_at)} に回復）`}
          </li>
        ))}
      </ul>
    </section>
  );
}

// 全体補正の処理状況（読み取り専用）。表示中だけ 30 秒ごとに更新し、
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
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <AdminFrame title="全体補正の処理状況">
      <div className="board-toolbar">
        <div role="group" aria-label="表示単位">
          <button
            type="button"
            aria-pressed={view === "files"}
            onClick={() => update("view", "")}
          >
            ファイル単位
          </button>
          <button
            type="button"
            aria-pressed={view === "requests"}
            onClick={() => update("view", "requests")}
          >
            リクエスト単位
          </button>
        </div>
        <label>
          組織ID
          <input
            inputMode="numeric"
            defaultValue={params.get("organization_id") ?? ""}
            onBlur={(event) => update("organization_id", event.target.value.trim())}
          />
        </label>
        <label>
          アップロードID
          <input
            defaultValue={params.get("submission_id") ?? ""}
            onBlur={(event) => update("submission_id", event.target.value.trim())}
          />
        </label>
        <button
          type="button"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
        >
          更新
        </button>
      </div>
      <QueryState query={query}>
        {(data) => (
          <div className="form-stack">
            <p role="status">{time(data.generated_at)} 時点</p>
            <Quota value={data.quota} />
            {data.view === "files" ? (
              <div className="board-lanes">
                {lanes.map(([key, label, description]) => {
                  const cards = data.lanes[key] ?? [];
                  return (
                    <section key={key} className="board-lane" aria-label={label}>
                      <h2>
                        {label} <span>{cards.length}</span>
                      </h2>
                      <p>{description}</p>
                      <ul>
                        {cards.map((card) => (
                          <FileCardView key={card.audio_job_id} card={card} />
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </div>
            ) : (
              <>
                <p>
                  1行が1回のAIリクエストです。同じメンバーの複数のアップロードの素材が、1つのリクエストにまとめられることがあります。
                </p>
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th scope="col">送信</th>
                      <th scope="col">送信理由</th>
                      <th scope="col">最古の待機</th>
                      <th scope="col">素材</th>
                      <th scope="col">アップロード</th>
                      <th scope="col">区間</th>
                      <th scope="col">推定入力</th>
                      <th scope="col">実績 入力/出力</th>
                      <th scope="col">結果</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.requests.map((card) => (
                      <RequestRow key={card.decision_id} card={card} />
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        )}
      </QueryState>
    </AdminFrame>
  );
}
