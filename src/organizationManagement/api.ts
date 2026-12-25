import { z } from "zod";

import { apiRequest } from "../api/client";
import { storageUsageSchema } from "../storage/storageUnits";
import { adminMetaSchema, membershipSchema, organizationSchema } from "../api/schemas";

const path = "/api/v1/organization_management/organizations";
const organizationDetailsSchema = organizationSchema.extend({
  description: z.string().nullable(),
  ...storageUsageSchema.partial().shape,
});
const roleSchema = membershipSchema.shape.role;
const memberSchema = z.object({
  id: z.number(),
  display_name: z.string(),
  role: roleSchema,
  status: z.enum(["active", "suspended"]),
  joined_at: z.string().nullable(),
});
const logSchema = z.object({
  id: z.number(),
  actor_kind: z.enum(["user", "external_share", "anonymous"]),
  actor_name: z.string().nullable(),
  occurred_at: z.string(),
});
const operationSchema = logSchema.extend({
  operation_type: z.string(),
  result: z.enum(["success", "failure", "denied"]),
  target_name: z.string().nullable(),
});
const accessSchema = logSchema.extend({
  action: z.string(),
  filename: z.string().nullable(),
});
const detailsResponse = z.object({ data: organizationDetailsSchema });

export const organizationManagementKeys = {
  all: ["organization-management"] as const,
  viewer: (viewerId: number) => [...organizationManagementKeys.all, viewerId] as const,
  organizations: (viewerId: number, page: string) =>
    [...organizationManagementKeys.viewer(viewerId), "organizations", page] as const,
  organization: (viewerId: number, organizationId: number) =>
    [...organizationManagementKeys.viewer(viewerId), organizationId] as const,
};

type CollectionPath = "members" | "operation_logs" | "drive_item_access_logs";

export const organizationCollections = {
  members: memberSchema,
  operation_logs: operationSchema,
  drive_item_access_logs: accessSchema,
};

async function fetchCollection<T>(
  schema: z.ZodType<T>,
  url: string,
  page: string,
  signal: AbortSignal,
) {
  const response = await apiRequest<unknown>(`${url}?${page}`, { signal });
  return z.object({ data: z.array(schema), meta: adminMetaSchema }).parse(response);
}

export function fetchManagedOrganizations(page: string, signal: AbortSignal) {
  return fetchCollection(organizationSchema, path, page, signal);
}

export async function fetchManagedOrganization(
  organizationId: number,
  signal: AbortSignal,
) {
  const response = await apiRequest<unknown>(`${path}/${organizationId}`, { signal });
  return detailsResponse.parse(response).data;
}

export function fetchOrganizationCollection<T>(
  organizationId: number,
  collection: CollectionPath,
  schema: z.ZodType<T>,
  page: string,
  signal: AbortSignal,
) {
  return fetchCollection(
    schema,
    `${path}/${organizationId}/${collection}`,
    page,
    signal,
  );
}

export async function renameManagedOrganization(organizationId: number, name: string) {
  const response = await apiRequest<unknown>(`${path}/${organizationId}`, {
    method: "PATCH",
    body: { organization: { name } },
  });
  return detailsResponse.parse(response).data;
}
