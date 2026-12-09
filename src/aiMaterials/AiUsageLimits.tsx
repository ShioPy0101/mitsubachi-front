import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { QueryState } from "../admin/components/AdminScaffold";
import { apiRequest } from "../api/client";
import { useAudioPreferences } from "./audioPreferences";

const limitResponse = z.object({
  data: z.object({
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
  const flags = useAudioPreferences(organizationId);
  const enabled = flags.data?.enabled === true;
  const path = `/api/v1/organizations/${organizationId}/admin/${
    userId === undefined
      ? "ai_material_tenant_settings"
      : `users/${userId}/ai_material_settings`
  }`;
  const key = ["ai-usage-limits", path] as const;
  const query = useQuery({
    queryKey: key,
    enabled,
    queryFn: async () => limitResponse.parse(await apiRequest(path)).data,
  });
  if (!enabled) return null;

  return (
    <section className="admin-section">
      <h2>{userId === undefined ? "組織のAI使用量" : "ユーザーのAI使用量"}</h2>
      <QueryState query={query}>
        {({ usage, analysis_paused }) => {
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
                今月のクラウド音声 {Math.floor(seconds / 1000)}秒・クラウド補正・要約{" "}
                {summaries}回
              </p>
              {analysis_paused ? <p>AI解析は一時停止中です。</p> : null}
            </>
          );
        }}
      </QueryState>
    </section>
  );
}
