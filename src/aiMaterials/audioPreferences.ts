import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useContext } from "react";
import { z } from "zod";
import { apiRequest } from "../api/client";
import { AuthContext } from "../auth/AuthContext";

const schema = z.object({
  data: z.object({
    enabled: z.boolean(),
    ai_materials: z.object({
      view: z.boolean(),
      upload: z.boolean(),
      split: z.boolean(),
      analyze: z.boolean(),
      search: z.boolean(),
    }),
    audio_organizing: z
      .object({
        detection: z.enum(["silence", "browser_vad"]),
        transcription: z.enum(["none", "browser", "cloud"]),
        gemini: z.boolean(),
      })
      .nullable(),
  }),
});

export const aiMembershipSettingsKey = (organizationId: number) =>
  ["ai-membership-settings", organizationId] as const;

const audioPreferencesKey = "organization-audio-preferences";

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
