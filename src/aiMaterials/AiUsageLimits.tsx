import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { QueryState } from "../admin/components/AdminScaffold";
import { apiRequest } from "../api/client";
import { Button } from "../components/Button";
import { useOrganizationFlags } from "../featureFlags/api";

const units = {
  cloud_audio_daily_ms: { label: "クラウド音声 日次（秒）", divisor: 1000 },
  cloud_audio_monthly_ms: { label: "クラウド音声 月次（秒）", divisor: 1000 },
  summary_daily_requests: { label: "要約 日次（回）", divisor: 1 },
  summary_monthly_requests: { label: "要約 月次（回）", divisor: 1 },
};
const limitsSchema = z.object({
  cloud_audio_daily_ms: z.number(),
  cloud_audio_monthly_ms: z.number(),
  summary_daily_requests: z.number(),
  summary_monthly_requests: z.number(),
});
const limitResponse = z.object({
  data: z.object({
    limits: limitsSchema,
    maximums: limitsSchema,
    analysis_paused: z.boolean().optional(),
    usage: z.object({
      monthly: z.object({
        membership_audio_ms: z.number(),
        organization_audio_ms: z.number(),
        membership: z.record(z.string(), z.number()),
        organization: z.record(z.string(), z.number()),
      }),
    }),
  }),
});

export function AiUsageLimits({
  organizationId,
  userId,
}: {
  organizationId: number;
  userId?: number;
}) {
  const flags = useOrganizationFlags(organizationId);
  const enabled =
    flags.data?.flags.ai_material_management === true &&
    flags.data.flags.audio_material_management === true;
  const path = `/api/v1/organizations/${organizationId}/admin/${
    userId === undefined
      ? "ai_material_tenant_settings"
      : `users/${userId}/ai_material_settings`
  }`;
  const client = useQueryClient();
  const key = ["ai-usage-limits", path] as const;
  const query = useQuery({
    queryKey: key,
    enabled,
    queryFn: async () => limitResponse.parse(await apiRequest(path)).data,
  });
  const change = useMutation({
    mutationFn: async (body: {
      limits?: Record<string, number>;
      analysis_paused?: boolean;
    }) => limitResponse.parse(await apiRequest(path, { method: "PATCH", body })).data,
    onSuccess: (data) => client.setQueryData(key, data),
  });
  if (!enabled) return null;

  return (
    <section className="admin-section">
      <h2>{userId === undefined ? "組織のAI使用量" : "ユーザーのAI使用量"}</h2>
      <QueryState query={query}>
        {({ limits, maximums, usage, analysis_paused }) => {
          const monthly = usage.monthly;
          const seconds =
            userId === undefined
              ? monthly.organization_audio_ms
              : monthly.membership_audio_ms;
          const summaries =
            (userId === undefined ? monthly.organization : monthly.membership)
              .summary ?? 0;
          return (
            <>
              <p>
                今月のクラウド音声 {Math.floor(seconds / 1000)}秒・Gemini要約{" "}
                {summaries}回
              </p>
              <form
                key={JSON.stringify(limits)}
                onSubmit={(event) => {
                  event.preventDefault();
                  const fields = new FormData(event.currentTarget);
                  const values = Object.entries(units).map(
                    ([name, { divisor }]): [string, number] => [
                      name,
                      Math.round(Number(fields.get(name)) * divisor),
                    ],
                  );
                  change.mutate({ limits: Object.fromEntries(values) });
                }}
              >
                {(Object.keys(units) as (keyof typeof units)[]).map((name) => (
                  <label key={name} className="field">
                    <span>{units[name].label}</span>
                    <input
                      type="number"
                      name={name}
                      min={0}
                      max={maximums[name] / units[name].divisor}
                      step={1 / units[name].divisor}
                      defaultValue={limits[name] / units[name].divisor}
                      required
                    />
                  </label>
                ))}
                <Button type="submit" disabled={change.isPending}>
                  利用上限を保存
                </Button>
              </form>
              {analysis_paused !== undefined ? (
                <label className="field">
                  <span>AI解析を一時停止</span>
                  <input
                    type="checkbox"
                    checked={analysis_paused}
                    disabled={change.isPending}
                    onChange={(event) =>
                      change.mutate({ analysis_paused: event.target.checked })
                    }
                  />
                </label>
              ) : null}
              {change.isError ? <p role="alert">{change.error.message}</p> : null}
            </>
          );
        }}
      </QueryState>
    </section>
  );
}
