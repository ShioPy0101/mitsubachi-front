import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import { Button } from "../../components/Button";
import { AdminFrame, QueryState } from "../components/AdminScaffold";

const path = "/api/v1/system_admin/ai_gateway_settings";
const key = ["system-admin", "gateway-settings"];
const schema = z.object({
  data: z.object({
    request_limit: z.number().int().nonnegative(),
    development_gateway: z.boolean(),
    monthly_limit_micro_usd: z.number().int().positive().nullable(),
    daily_audio_ms_limit: z.number().int().positive().nullable(),
    daily_gemini_call_limit: z.number().int().positive().nullable(),
    requests_per_minute: z.number().int().positive().nullable(),
    maximum_concurrency: z.number().int().positive().nullable(),
  }),
});

export function GatewaySettingsPage() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: key,
    queryFn: async () => schema.parse(await apiRequest(path)).data,
  });
  const save = useMutation({
    mutationFn: async (settings: Record<string, number | null>) =>
      schema.parse(await apiRequest(path, { method: "PATCH", body: settings })).data,
    onSuccess: (data) => {
      client.setQueryData(key, data);
      void client.invalidateQueries({ queryKey: ["ai-audit"] });
    },
  });

  return (
    <AdminFrame title="AI Gatewayの上限設定">
      <QueryState query={query}>
        {(settings) => (
          <form
            className="form-stack admin-form"
            key={JSON.stringify(settings)}
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const read = (name: string) => {
                const value = form.get(name);
                return typeof value === "string" && value.trim() !== ""
                  ? Number(value)
                  : null;
              };
              const payload: Record<string, number | null> =
                settings.development_gateway
                  ? { request_limit: read("request_limit") ?? 0 }
                  : {
                      monthly_limit_micro_usd:
                        read("monthly_limit_usd") === null
                          ? null
                          : Math.round(read("monthly_limit_usd")! * 1_000_000),
                      daily_audio_ms_limit:
                        read("daily_audio_minutes") === null
                          ? null
                          : Math.round(read("daily_audio_minutes")! * 60_000),
                      daily_gemini_call_limit: read("daily_gemini_call_limit"),
                      requests_per_minute: read("requests_per_minute"),
                      maximum_concurrency: read("maximum_concurrency"),
                    };
              save.mutate(payload);
            }}
          >
            {settings.development_gateway && (
              <>
                <h3>開発用Gateway</h3>
                <label className="field">
                  起動後のリクエスト回数上限
                  <input
                    type="number"
                    name="request_limit"
                    min={0}
                    max={2_147_483_647}
                    step={1}
                    required
                    defaultValue={settings.request_limit}
                  />
                </label>
                <p>
                  文字起こしとAI補正で共用します。0回にすると外部APIへの送信を止めます。
                </p>
              </>
            )}
            {!settings.development_gateway && (
              <>
                <h3>本番用Gateway</h3>
                <p>
                  空欄にすると本番Gatewayのデプロイ設定値を使用します。保存後のリクエストから反映されます。
                </p>
                <label className="field">
                  月額費用上限（USD）
                  <input
                    type="number"
                    name="monthly_limit_usd"
                    min={0.01}
                    step={0.01}
                    defaultValue={
                      settings.monthly_limit_micro_usd === null
                        ? ""
                        : settings.monthly_limit_micro_usd / 1_000_000
                    }
                  />
                </label>
                <label className="field">
                  日次音声処理上限（分）
                  <input
                    type="number"
                    name="daily_audio_minutes"
                    min={0.001}
                    step="any"
                    defaultValue={
                      settings.daily_audio_ms_limit === null
                        ? ""
                        : settings.daily_audio_ms_limit / 60_000
                    }
                  />
                </label>
                <label className="field">
                  日次AIリクエスト上限
                  <input
                    type="number"
                    name="daily_gemini_call_limit"
                    min={1}
                    step={1}
                    defaultValue={settings.daily_gemini_call_limit ?? ""}
                  />
                </label>
                <label className="field">
                  毎分リクエスト上限
                  <input
                    type="number"
                    name="requests_per_minute"
                    min={1}
                    step={1}
                    defaultValue={settings.requests_per_minute ?? ""}
                  />
                </label>
                <label className="field">
                  同時実行上限
                  <input
                    type="number"
                    name="maximum_concurrency"
                    min={1}
                    step={1}
                    defaultValue={settings.maximum_concurrency ?? ""}
                  />
                </label>
              </>
            )}
            <Button type="submit" disabled={save.isPending}>
              上限を保存
            </Button>
            {save.isSuccess && <p role="status">上限を保存しました。</p>}
            {save.isError && <p role="alert">{save.error.message}</p>}
          </form>
        )}
      </QueryState>
    </AdminFrame>
  );
}
