import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useContext } from "react";
import { z } from "zod";
import { apiRequest } from "../api/client";
import { AuthContext } from "../auth/AuthContext";
import { limitsSchema } from "./audioLimits";

const schema = z.object({
  data: z.object({
    // 結果と履歴を閲覧できるか。
    enabled: z.boolean(),
    // 編集・再試行などの操作もできるか（canOperateAudio で読む）。
    can_operate: z.boolean().optional(),
    audio_organizing: z
      .object({
        detection: z.enum(["silence", "browser_vad"]),
        transcription: z.enum(["none", "browser", "cloud"]),
        gemini: z.boolean(),
      })
      .nullable(),
    // 新しい処理を始められる入口（canStartOrganizing で読む）。
    processing_modes: z.object({ drive: z.boolean(), batch: z.boolean() }).optional(),
    batch_max_sources: z.number().int().positive().nullish(),
    limits: limitsSchema.nullish(),
  }),
});

export type ProcessingMode = "drive" | "batch";

// 所属していない組織を開いたシステム管理者は、結果を閲覧できても編集や再試行はできない。
// 操作の可否を返さない（更新前の）API では、閲覧できる利用者は操作もできる。
export function canOperateAudio(
  preferences: z.infer<typeof schema>["data"] | undefined,
) {
  return !!preferences?.enabled && (preferences.can_operate ?? true);
}

// 閲覧の可否（enabled）とは別に、新しい処理を始められるかを決める。
// 入口を返さない（更新前の）API では、許可された組織はドライブからだけ始められる。
export function canStartOrganizing(
  preferences: z.infer<typeof schema>["data"] | undefined,
  mode: ProcessingMode,
) {
  if (!preferences?.audio_organizing) return false;
  return preferences.processing_modes?.[mode] ?? mode === "drive";
}

const audioPreferencesKey = "organization-audio-preferences";

export function invalidateAllAudioPreferences(client: QueryClient) {
  return client.invalidateQueries({ queryKey: [audioPreferencesKey] });
}

export function invalidateAudioPreferences(
  client: QueryClient,
  organizationId: number,
  userId?: number,
) {
  return client.invalidateQueries({
    queryKey: [audioPreferencesKey],
    predicate: ({ queryKey }) =>
      queryKey[2] === organizationId &&
      (userId === undefined || queryKey[1] === userId),
  });
}

export function useAudioPreferences(organizationId: number | null) {
  const auth = useContext(AuthContext);
  return useQuery({
    queryKey: [audioPreferencesKey, auth?.user?.id, organizationId],
    enabled: organizationId !== null && auth?.status === "authenticated",
    retry: false,
    refetchOnWindowFocus: "always",
    queryFn: async ({ signal }) =>
      schema.parse(
        await apiRequest(`/api/v1/organizations/${organizationId}/audio_preferences`, {
          signal,
        }),
      ).data,
  });
}
