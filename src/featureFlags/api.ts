import { useQuery } from "@tanstack/react-query";
import { useContext } from "react";
import { z } from "zod";
import { apiRequest } from "../api/client";
import { AuthContext } from "../auth/AuthContext";

const aiCapabilities = z.object({
  view: z.boolean(),
  upload: z.boolean(),
  split: z.boolean(),
  analyze: z.boolean(),
  search: z.boolean(),
});
const organizationFlags = z.object({
  data: z.object({
    flags: z.record(z.string(), z.boolean()),
    ai_materials: aiCapabilities,
    audio_organizing: z
      .object({
        detection: z.enum(["silence", "browser_vad"]),
        transcription: z.enum(["none", "browser", "cloud"]),
        gemini: z.boolean(),
      })
      .nullish(),
  }),
});
const definition = z.object({
  key: z.string(),
  default_enabled: z.boolean(),
  emergency_disabled: z.boolean(),
  override: z.boolean().nullable(),
});

export const adminFlagsKey = (organizationId: number) =>
  ["admin-feature-flags", organizationId] as const;

const systemPrefix = "/api/v1/system_admin";
const adminPath = (organizationId: number) =>
  `${systemPrefix}/organizations/${organizationId}/feature_flags`;

export function useOrganizationFlags(organizationId: number | null) {
  const auth = useContext(AuthContext);
  return useQuery({
    queryKey: ["organization-feature-flags", auth?.user?.id, organizationId],
    enabled: organizationId !== null && auth?.status === "authenticated",
    retry: false,
    queryFn: async () => {
      const response = await apiRequest<unknown>(
        `/api/v1/organizations/${organizationId}/feature_flags`,
      );
      return organizationFlags.parse(response).data;
    },
  });
}

export async function fetchAdminFlags(organizationId: number) {
  return z
    .object({ data: z.array(definition) })
    .parse(await apiRequest<unknown>(adminPath(organizationId))).data;
}

export function setFlagOverride(
  organizationId: number,
  key: string,
  enabled: boolean | null,
) {
  return apiRequest(`${adminPath(organizationId)}/${encodeURIComponent(key)}`, {
    method: "PATCH",
    body: { enabled },
  });
}

export function updateFlagDefinition(
  key: string,
  changes: Partial<
    Pick<z.infer<typeof definition>, "default_enabled" | "emergency_disabled">
  >,
) {
  return apiRequest(`${systemPrefix}/feature_flags/${encodeURIComponent(key)}`, {
    method: "PATCH",
    body: changes,
  });
}

export function createFlagDefinition(key: string) {
  return apiRequest(`${systemPrefix}/feature_flags`, { method: "POST", body: { key } });
}
