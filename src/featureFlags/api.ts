import { z } from "zod";
import { apiRequest } from "../api/client";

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
