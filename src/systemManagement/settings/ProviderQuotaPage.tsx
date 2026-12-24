import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import { AdminFrame, QueryState } from "../components/AdminScaffold";

const path = "/api/v1/system_admin/ai_provider_quota";
const count = z.number().int().nonnegative();
const pool = z.object({
  provider: z.enum(["gemini", "workers_ai"]),
  quota_unit: z.string().nullable(),
  model: z.string().nullable(),
  model_pool: z.string().nullable().optional(),
  limits: z
    .object({ rpm: count, tpm: count, rpd: count, tpd: count, concurrency: count })
    .partial(),
  usage: z
    .object({
      minute_requests: count,
      minute_tokens: count,
      day_requests: count,
      day_tokens: count,
      active: count,
    })
    .partial(),
  day: z.string().nullable(),
  day_resets_at: z.string().nullable(),
  waiting_reason: z.string().nullable(),
  available_at: z.string().nullable(),
});
const schema = z.object({
  data: z.object({
    observed_at: z.string().nullable(),
    refreshed_at: z.string().nullable(),
    stale: z.boolean(),
    pools: z.array(pool),
    workers_ai_neurons: z
      .object({
        limit: count.optional(),
        used: count.optional(),
        resets_at: z.string().nullable(),
      })
      .nullable(),
  }),
});

const providers = { gemini: "Gemini", workers_ai: "Cloudflare Workers AI" } as const;
const reasons: Record<string, string> = {
  provider: "提供元が利用枠の上限を返しました",
  unavailable: "提供元の一時的な障害（503）のため休止中",
  rpd: "1日のリクエスト数（RPD）",
  tpd: "1日の入力トークン数（TPD）",
  neurons_per_day: "1日のNeuron数",
  rpm: "1分のリクエスト数（RPM）",
  tpm: "1分の入力トークン数（TPM）",
  concurrency: "同時実行数",
};

// Gateway が同じ用途のモデルを順番に使い分けるまとまり。
const modelPools: Record<string, string> = {
  text: "文章補正・素材命名",
  transcription: "文字起こし",
  decision: "駅名の選択",
};

function time(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("ja-JP", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function used(value: number | undefined, limit: number | undefined) {
  if (limit === undefined)
    return value === undefined ? "—" : `${value.toLocaleString()}（上限なし）`;
  return `${(value ?? 0).toLocaleString()} / ${limit.toLocaleString()}`;
}

// Read-only: limits are part of each environment's Gateway deployment.
export function ProviderQuotaPage() {
  const query = useQuery({
    queryKey: ["system-admin", "provider-quota"],
    queryFn: async () => schema.parse(await apiRequest(path)).data,
    refetchInterval: 60_000,
  });
  return (
    <AdminFrame title="AI利用枠">
      <QueryState query={query}>
        {(status) => (
          <div className="form-stack">
            <p>
              外部AIのレート制限ごとの使用量です。上限は各環境のGatewayのデプロイ設定（PROVIDER_LIMITS）で決まり、
              この画面からは変更できません。上限に達した処理は失敗にせず、回復時刻に自動で再開します。
              同じ用途のモデルはGatewayが順番に使い分け、待機中・休止中のモデルは空くまで使いません。
            </p>
            <p role="status">
              {status.observed_at
                ? `${time(status.observed_at)} 時点の状況${
                    status.stale ? "（音声ワーカーから最新の報告が届いていません）" : ""
                  }`
                : "まだGatewayの報告がありません。音声ワーカーが起動すると1分ごとに更新されます。"}
            </p>
            {status.pools.length > 0 && (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">提供元・モデル</th>
                    <th scope="col">用途</th>
                    <th scope="col">1分のリクエスト</th>
                    <th scope="col">1分の入力トークン</th>
                    <th scope="col">1日のリクエスト</th>
                    <th scope="col">1日の入力トークン</th>
                    <th scope="col">実行中</th>
                    <th scope="col">状態</th>
                  </tr>
                </thead>
                <tbody>
                  {status.pools.map((row) => (
                    <tr key={`${row.provider}/${row.quota_unit}/${row.model}`}>
                      <th scope="row">
                        {providers[row.provider]}
                        <div>{row.model}</div>
                        {row.quota_unit && <div>割当単位 {row.quota_unit}</div>}
                      </th>
                      <td>
                        {row.model_pool
                          ? (modelPools[row.model_pool] ?? row.model_pool)
                          : "—"}
                      </td>
                      <td>{used(row.usage.minute_requests, row.limits.rpm)}</td>
                      <td>{used(row.usage.minute_tokens, row.limits.tpm)}</td>
                      <td>
                        {used(row.usage.day_requests, row.limits.rpd)}
                        <div>{time(row.day_resets_at)} にリセット</div>
                      </td>
                      <td>{used(row.usage.day_tokens, row.limits.tpd)}</td>
                      <td>{used(row.usage.active, row.limits.concurrency)}</td>
                      <td>
                        {row.waiting_reason ? (
                          <>
                            <strong>
                              {row.waiting_reason === "unavailable"
                                ? "休止中"
                                : "待機中"}
                            </strong>
                            <div>
                              {reasons[row.waiting_reason] ?? row.waiting_reason}
                            </div>
                            <div>{time(row.available_at)} に再開</div>
                          </>
                        ) : (
                          "送信可能"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {status.workers_ai_neurons && (
              <p>
                Cloudflare Workers AI の1日のNeuron{" "}
                {used(status.workers_ai_neurons.used, status.workers_ai_neurons.limit)}
                （{time(status.workers_ai_neurons.resets_at)} にリセット）
              </p>
            )}
          </div>
        )}
      </QueryState>
    </AdminFrame>
  );
}
