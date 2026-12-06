import { useQuery } from "@tanstack/react-query";
import { useContext } from "react";
import { z } from "zod";
import { apiRequest } from "../api/client";
import { AuthContext } from "../auth/AuthContext";

const schema = z.object({
  data: z.object({
    enabled: z.boolean(),
    audio_only_uploads: z.boolean(),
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

export function useAudioPreferences(organizationId: number | null) {
  const auth = useContext(AuthContext);
  return useQuery({
    queryKey: ["organization-audio-preferences", auth?.user?.id, organizationId],
    enabled: organizationId !== null && auth?.status === "authenticated",
    retry: false,
    queryFn: async () =>
      schema.parse(
        await apiRequest(`/api/v1/organizations/${organizationId}/audio_preferences`),
      ).data,
  });
}
