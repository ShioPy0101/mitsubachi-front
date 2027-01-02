import {
  queryOptions,
  useQueries,
  useQuery,
  type QueryClient,
} from "@tanstack/react-query";
import { useContext } from "react";
import { z } from "zod";
import { apiRequest } from "../api/client";
import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { limitsSchema } from "./audioLimits";

const schema = z.object({
  data: z.object({
    // 結果と履歴を閲覧できるか。
    enabled: z.boolean(),
    // 編集・再試行などの操作もできるか（canOperateAudio で読む）。
    can_operate: z.boolean().optional(),
    // 操作できない理由（readOnlyReason で読む）。知らない理由が増えても、設定全体を読めなくしない。
    operation_blockers: z.array(z.string()).optional(),
    audio_organizing: z
      .object({
        detection: z.enum(["silence", "browser_vad"]),
        transcription: z.enum(["none", "browser", "cloud"]),
        gemini: z.boolean(),
        content_placement: z.boolean().optional(),
      })
      .nullable(),
    // 新しい処理を始められる入口（canStartOrganizing で読む）。
    processing_modes: z.object({ drive: z.boolean(), batch: z.boolean() }).optional(),
    batch_max_sources: z.number().int().positive().nullish(),
    limits: limitsSchema.nullish(),
    // 希望する素材名の形式や具体例。更新前の API は返さない。
    naming_examples: z.array(z.string()).nullish(),
    // 組織の設定を変更できるか。
    can_manage: z.boolean().optional(),
    // 文字起こしを端末に保存してよいか。更新前の API は返さない。
    offline_transcripts: z.boolean().optional(),
  }),
});

export type ProcessingMode = "drive" | "batch";

// システム管理者は、所属していない組織や AI 機能が無効な組織では、結果を閲覧できても編集や再試行はできない。
// 操作の可否を返さない（更新前の）API では、閲覧できる利用者は操作もできる。
export function canOperateAudio(
  preferences: z.infer<typeof schema>["data"] | undefined,
) {
  return !!preferences?.enabled && (preferences.can_operate ?? true);
}

// 閲覧とダウンロードだけができる理由。所属していないことと AI 機能が無効なことは、必要な対応が違うので分けて伝える。
export function readOnlyReason(
  preferences: z.infer<typeof schema>["data"] | undefined,
) {
  if (!preferences?.enabled || canOperateAudio(preferences)) return undefined;
  const reasons = [
    preferences.operation_blockers?.includes("not_member") &&
      "この組織に所属していない",
    preferences.operation_blockers?.includes("ai_disabled") &&
      "この組織のAI機能が無効になっている",
  ].filter(Boolean);
  return `${reasons.length ? `${reasons.join("、")}ため、` : ""}処理の開始・再試行と、本文の編集はできません。保存済みの結果と履歴の閲覧と、音声区間のダウンロードはできます。`;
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

export async function saveNamingExamples(organizationId: number, examples: string[]) {
  const reply = schema.parse(
    await apiRequest(`/api/v1/organizations/${organizationId}/audio_preferences`, {
      method: "PATCH",
      body: { naming_examples: examples },
    }),
  );
  return reply.data.naming_examples ?? [];
}

function audioPreferencesOptions(
  organizationId: number | null,
  auth: AuthContextValue | null,
) {
  return queryOptions({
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

export function useAudioPreferences(organizationId: number | null) {
  return useQuery(audioPreferencesOptions(organizationId, useContext(AuthContext)));
}

/** 所属する組織のどれかが、文字起こしの端末への保存を許しているか。 */
export function useOfflineTranscriptsAllowed() {
  const auth = useContext(AuthContext);
  return useQueries({
    queries: (auth?.user?.memberships ?? [])
      .filter(({ status }) => status === "active")
      .map(({ organization }) => audioPreferencesOptions(organization.id, auth)),
  }).some(({ data }) => data?.offline_transcripts === true);
}
