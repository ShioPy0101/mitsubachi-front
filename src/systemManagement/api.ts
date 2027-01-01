import { z } from "zod";

import { apiRequest, apiUrl } from "../api/client";
import {
  adminMetaSchema,
  driveItemSchema,
  membershipSchema,
  organizationSchema,
  type AdminMeta,
  userSchema,
} from "../api/schemas";

export const adminKeys = {
  all: ["system-management"] as const,
  dashboard: () => [...adminKeys.all, "dashboard"] as const,
  organizations: (query: string) => [...adminKeys.all, "organizations", query] as const,
  organization: (id: number) => [...adminKeys.all, "organizations", id] as const,
  memberships: (id: number, query: string) =>
    [...adminKeys.all, "memberships", id, query] as const,
  users: (query: string) => [...adminKeys.all, "users", query] as const,
  user: (id: number) => [...adminKeys.all, "users", id] as const,
  driveItems: (query: string) => [...adminKeys.all, "drive-items", query] as const,
  driveItem: (id: number) => [...adminKeys.all, "drive-items", id] as const,
  operationLogs: (query: string) =>
    [...adminKeys.all, "operation-logs", query] as const,
  operationLog: (id: number) => [...adminKeys.all, "operation-logs", id] as const,
  driveItemAccessLogs: (query: string) =>
    [...adminKeys.all, "drive-item-access-logs", query] as const,
  driveItemAccessLog: (id: number) =>
    [...adminKeys.all, "drive-item-access-logs", id] as const,
  systemEvents: (query: string) => [...adminKeys.all, "system-events", query] as const,
  systemEvent: (id: number) => [...adminKeys.all, "system-events", id] as const,
  uploadMetrics: (query: string) =>
    [...adminKeys.all, "upload-metrics", query] as const,
  uploadMetric: (id: string) => [...adminKeys.all, "upload-metrics", id] as const,
};

export const adminOrganizationSchema = organizationSchema.extend({
  description: z.string().nullable().optional(),
  users_count: z.number().optional(),
  drive_items_count: z.number().optional(),
  storage_bytes: z.number().optional(),
  storage_limit_bytes: z.number().nullable().optional(),
  storage_trash_bytes: z.number().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});

export const adminDriveItemSchema = driveItemSchema.extend({
  organization_name: z.string().optional(),
  owner_email: z.string().nullable().optional(),
  upload_ip_address: z.string().nullable().optional(),
  uploaded_at: z.string().nullable().optional(),
});

const actorSchema = z.object({
  kind: z.enum(["user", "external_share", "anonymous"]),
  id: z.number().nullable(),
  display_name: z.string().nullable(),
});

const targetSchema = z.object({
  type: z.string().nullable(),
  id: z.number().nullable(),
  display_name: z.string().nullable().optional(),
});

export const operationLogSchema = z.object({
  id: z.number(),
  organization_id: z.number().nullable(),
  organization_name: z.string().nullable().optional(),
  actor: actorSchema,
  operation_type: z.string(),
  result: z.enum(["success", "failure", "denied"]),
  target: targetSchema,
  change_set: z.record(z.string(), z.unknown()),
  metadata: z.record(z.string(), z.unknown()),
  ip_address: z.string().nullable(),
  user_agent: z.string().nullable(),
  request_id: z.string().nullable(),
  occurred_at: z.string(),
});

export const driveItemAccessLogSchema = z.object({
  id: z.number(),
  organization_id: z.number(),
  organization_name: z.string().nullable().optional(),
  actor: actorSchema,
  action: z.string(),
  drive_item: z.object({ id: z.number().nullable(), filename: z.string().nullable() }),
  metadata: z.record(z.string(), z.unknown()),
  ip_address: z.string().nullable(),
  user_agent: z.string().nullable(),
  request_id: z.string().nullable(),
  batch_id: z.string().nullable(),
  occurred_at: z.string(),
});

export const systemEventSchema = z.object({
  id: z.number(),
  organization_id: z.number().nullable(),
  event_type: z.string(),
  severity: z.enum(["info", "warning", "error", "critical"]),
  source: z.string(),
  target: targetSchema,
  related_user_id: z.number().nullable().optional(),
  request_id: z.string().nullable(),
  job_id: z.string().nullable().optional(),
  trace_id: z.string().nullable().optional(),
  error_class: z.string().nullable().optional(),
  error_message: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  summary: z.string().optional(),
  occurred_at: z.string(),
});

export const organizationInviteSchema = z.object({
  id: z.number(),
  organization_id: z.number(),
  organization_name: z.string(),
  code: z.string(),
  expires_at: z.string(),
  used_at: z.string().nullable().optional(),
  used_by_user_id: z.number().nullable().optional(),
  stand_by_at: z.string().nullable().optional(),
  stand_by_user_id: z.number().nullable().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});

export const dashboardSchema = z.object({
  organizations_count: z.number().optional(),
  users_count: z.number().optional(),
  active_users_count: z.number().optional(),
  drive_items_count: z.number().optional(),
  files_count: z.number().optional(),
  directories_count: z.number().optional(),
  total_storage_bytes: z.number().optional(),
  operation_logs_count: z.number().optional(),
  recent_users: z.array(userSchema).optional(),
  recent_drive_items: z.array(driveItemSchema).optional(),
});

export type AdminOrganization = z.infer<typeof adminOrganizationSchema>;
export type AdminUser = z.infer<typeof userSchema>;
export type AdminDriveItem = z.infer<typeof adminDriveItemSchema>;
export type OperationLog = z.infer<typeof operationLogSchema>;
export type DriveItemAccessLog = z.infer<typeof driveItemAccessLogSchema>;
export type SystemEvent = z.infer<typeof systemEventSchema>;
export type OrganizationInvite = z.infer<typeof organizationInviteSchema>;
export type Dashboard = z.infer<typeof dashboardSchema>;

export const uploadMetricSchema = z.object({
  upload_session_id: z.string(),
  organization_id: z.number(),
  organization_name: z.string(),
  user_id: z.number(),
  user_name: z.string(),
  upload_kind: z.enum(["single", "multiple", "folder"]),
  status: z.enum([
    "in_progress",
    "completed",
    "completed_with_errors",
    "failed",
    "cancelled",
    "abandoned",
  ]),
  started_at: z.string(),
  completed_at: z.string().nullable(),
  last_observed_at: z.string(),
  total_files: z.number(),
  total_bytes: z.number(),
  completed_files: z.number(),
  completed_bytes: z.number(),
  failed_files: z.number(),
  retried_files: z.number(),
  retry_count: z.number(),
  cancelled_files: z.number(),
  max_concurrency: z.number(),
  elapsed_ms: z.number(),
  effective_throughput_bytes_per_second: z.number(),
  // null は計測していないセッション。項目を返さない（更新前の）API にも対応する。
  transfer_ms: z.number().nullish(),
  encoding_ms: z.number().nullish(),
  transfer_throughput_bytes_per_second: z.number().nullish(),
  min_file_size_bytes: z.number(),
  max_file_size_bytes: z.number(),
  average_file_size_bytes: z.number(),
  max_relative_depth: z.number(),
  under_1mb_count: z.number(),
  between_1mb_and_100mb_count: z.number(),
  between_100mb_and_1gb_count: z.number(),
  over_1gb_count: z.number(),
  progress_stall_count: z.number(),
  long_task_count: z.number(),
  long_task_total_duration_ms: z.number(),
  long_task_max_duration_ms: z.number(),
  background_duration_ms: z.number(),
  frontend_version: z.string().nullable(),
  backend_version: z.string().nullable(),
  http_status_counts: z.record(z.string(), z.number()),
  error_code_counts: z.record(z.string(), z.number()),
  metadata: z.record(z.string(), z.unknown()),
  needs_review: z.array(z.string()),
  request_ids: z.array(z.string()).optional(),
  related_operation_logs: z
    .array(
      z.object({
        id: z.number(),
        operation_type: z.string(),
        result: z.string(),
        request_id: z.string().nullable(),
        occurred_at: z.string(),
      }),
    )
    .optional(),
});

const uploadMetricRateSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() !== "" ? Number(value) : value),
  z.number().finite(),
);

export const uploadMetricSummarySchema = z.object({
  session_count: z.number(),
  total_bytes: z.number(),
  total_files: z.number(),
  session_success_rate: z.number(),
  failed_sessions: z.number(),
  partial_failure_sessions: z.number(),
  abandoned_sessions: z.number(),
  file_failure_rate: uploadMetricRateSchema,
  retry_rate: uploadMetricRateSchema,
  retry_count: z.number(),
  average_throughput_bytes_per_second: z.number(),
  p50_throughput_bytes_per_second: z.number(),
  p95_elapsed_ms: z.number(),
  max_upload_bytes: z.number(),
  p50_transfer_throughput_bytes_per_second: z.number().nullish(),
  encoded_sessions: z.number().optional(),
});

export const uploadMetricTimeseriesSchema = z.object({
  bucket: z.string(),
  session_count: z.number(),
  total_bytes: z.number(),
  total_files: z.number(),
  failed_sessions: z.number(),
  partial_failure_sessions: z.number(),
  abandoned_sessions: z.number(),
  p50_throughput_bytes_per_second: z.number(),
  p10_throughput_bytes_per_second: z.number(),
  p50_elapsed_ms: z.number(),
  p95_elapsed_ms: z.number(),
  file_failure_rate: uploadMetricRateSchema,
  retry_rate: uploadMetricRateSchema,
});

export type UploadMetric = z.infer<typeof uploadMetricSchema>;
export type UploadMetricSummary = z.infer<typeof uploadMetricSummarySchema>;
export type UploadMetricTimeseries = z.infer<typeof uploadMetricTimeseriesSchema>;
export type AdminList<T> = { data: T[]; meta: AdminMeta };

function adminPath(suffix: string) {
  return `/api/v1/admin${suffix}`;
}

export function adminUiPath(suffix: string) {
  return `/system-admin${suffix}`;
}

function parseEnvelope<T>(schema: z.ZodType<T>, payload: unknown): T {
  const envelopeSchema = z.object({ data: z.unknown() });
  const enveloped = envelopeSchema.safeParse(payload);
  return schema.parse(enveloped.success ? enveloped.data.data : payload);
}

function parseAdminList<T>(schema: z.ZodType<T>, payload: unknown): AdminList<T> {
  const base = z
    .object({
      data: z.array(z.unknown()),
      meta: adminMetaSchema,
    })
    .parse(payload);

  return {
    data: base.data.map((item) => schema.parse(item)),
    meta: base.meta,
  };
}

export async function fetchDashboard(): Promise<Dashboard> {
  return parseEnvelope(
    dashboardSchema,
    await apiRequest<unknown>(adminPath("/dashboard")),
  );
}

export async function fetchOrganizations(
  query: string,
): Promise<AdminList<AdminOrganization>> {
  return parseAdminList(
    adminOrganizationSchema,
    await apiRequest<unknown>(`/api/v1/admin/organizations${query}`),
  );
}

export async function fetchOrganization(id: number): Promise<AdminOrganization> {
  return parseEnvelope(
    adminOrganizationSchema,
    await apiRequest<unknown>(`/api/v1/admin/organizations/${id}`),
  );
}

export function createOrganization(input: {
  name: string;
  template?: "standard" | "audio_materials";
}): Promise<AdminOrganization> {
  return apiRequest<unknown>("/api/v1/admin/organizations", {
    method: "POST",
    body: { organization: input },
  }).then((response) => parseEnvelope(adminOrganizationSchema, response));
}

export function updateOrganization(input: {
  id: number;
  name: string;
  description: string;
}): Promise<AdminOrganization> {
  return apiRequest<unknown>(`/api/v1/admin/organizations/${input.id}`, {
    method: "PATCH",
    body: { organization: { name: input.name, description: input.description } },
  }).then((response) => parseEnvelope(adminOrganizationSchema, response));
}

export function createOrganizationInvite(input: {
  organizationId: number;
  expiresAt: string;
}): Promise<OrganizationInvite> {
  return apiRequest<unknown>(adminPath("/organization_invites"), {
    method: "POST",
    body: {
      organization_invite: {
        organization_id: input.organizationId,
        expires_at: input.expiresAt,
      },
    },
  }).then((response) => parseEnvelope(organizationInviteSchema, response));
}

export async function fetchUsers(query: string): Promise<AdminList<AdminUser>> {
  return parseAdminList(
    userSchema,
    await apiRequest<unknown>(`${adminPath("/users")}${query}`),
  );
}

export async function fetchUser(id: number): Promise<AdminUser> {
  return parseEnvelope(
    userSchema,
    await apiRequest<unknown>(adminPath(`/users/${id}`)),
  );
}

export function updateUser(input: {
  id: number;
  name: string;
  email: string;
  role: "member" | "system_admin";
}): Promise<AdminUser> {
  return apiRequest<unknown>(adminPath(`/users/${input.id}`), {
    method: "PATCH",
    body: {
      user: {
        name: input.name,
        email: input.email,
        role: input.role,
      },
    },
  }).then((response) => parseEnvelope(userSchema, response));
}

export function suspendUser(id: number): Promise<AdminUser> {
  return apiRequest<unknown>(adminPath(`/users/${id}/suspend`), {
    method: "PATCH",
  }).then((response) => parseEnvelope(userSchema, response));
}

export function unsuspendUser(id: number): Promise<AdminUser> {
  return apiRequest<unknown>(adminPath(`/users/${id}/unsuspend`), {
    method: "PATCH",
  }).then((response) => parseEnvelope(userSchema, response));
}

export async function fetchAdminDriveItems(
  query: string,
): Promise<AdminList<AdminDriveItem>> {
  return parseAdminList(
    adminDriveItemSchema,
    await apiRequest<unknown>(`${adminPath("/drive_items")}${query}`),
  );
}

export async function fetchAdminDriveItem(id: number): Promise<AdminDriveItem> {
  return parseEnvelope(
    adminDriveItemSchema,
    await apiRequest<unknown>(adminPath(`/drive_items/${id}`)),
  );
}

export function deleteAdminDriveItem(id: number): Promise<AdminDriveItem> {
  return apiRequest<unknown>(adminPath(`/drive_items/${id}`), {
    method: "DELETE",
  }).then((response) => parseEnvelope(adminDriveItemSchema, response));
}

export function restoreAdminDriveItem(id: number): Promise<AdminDriveItem> {
  return apiRequest<unknown>(adminPath(`/drive_items/${id}/restore`), {
    method: "PATCH",
  }).then((response) => parseEnvelope(adminDriveItemSchema, response));
}

export function purgeAdminDriveItem(id: number): Promise<{ message: string }> {
  return apiRequest<unknown>(adminPath(`/drive_items/${id}/purge`), {
    method: "DELETE",
  }).then((response) =>
    z
      .object({
        message: z.string(),
      })
      .parse(response),
  );
}

export function adminDriveItemPreviewUrl(id: number) {
  return apiUrl(adminPath(`/drive_items/${id}/preview`));
}

export function adminDriveItemDownloadUrl(id: number) {
  return apiUrl(adminPath(`/drive_items/${id}/download`));
}

export function adminDriveItemStreamUrl(id: number) {
  return apiUrl(adminPath(`/drive_items/${id}/stream`));
}

export async function fetchOperationLogs(
  query: string,
): Promise<AdminList<OperationLog>> {
  return parseAdminList(
    operationLogSchema,
    await apiRequest<unknown>(`${adminPath("/operation_logs")}${query}`),
  );
}

export async function fetchOperationLog(id: number): Promise<OperationLog> {
  return parseEnvelope(
    operationLogSchema,
    await apiRequest<unknown>(adminPath(`/operation_logs/${id}`)),
  );
}

export async function fetchDriveItemAccessLogs(
  query: string,
): Promise<AdminList<DriveItemAccessLog>> {
  return parseAdminList(
    driveItemAccessLogSchema,
    await apiRequest<unknown>(`${adminPath("/drive_item_access_logs")}${query}`),
  );
}

export async function fetchDriveItemAccessLog(id: number): Promise<DriveItemAccessLog> {
  return parseEnvelope(
    driveItemAccessLogSchema,
    await apiRequest<unknown>(adminPath(`/drive_item_access_logs/${id}`)),
  );
}

export async function fetchSystemEvents(
  query: string,
): Promise<AdminList<SystemEvent>> {
  const path = "/api/v1/system_admin/system_events";
  return parseAdminList(
    systemEventSchema,
    await apiRequest<unknown>(`${path}${query}`),
  );
}

export async function fetchSystemEvent(id: number): Promise<SystemEvent> {
  const path = `/api/v1/system_admin/system_events/${id}`;
  return parseEnvelope(systemEventSchema, await apiRequest<unknown>(path));
}

export async function fetchUploadMetrics(
  query: string,
): Promise<AdminList<UploadMetric>> {
  return parseAdminList(
    uploadMetricSchema,
    await apiRequest<unknown>(`/api/v1/system_admin/upload_metrics${query}`),
  );
}

export async function fetchUploadMetric(id: string): Promise<UploadMetric> {
  return parseEnvelope(
    uploadMetricSchema,
    await apiRequest<unknown>(`/api/v1/system_admin/upload_metrics/${id}`),
  );
}

export async function fetchUploadMetricSummary(
  query: string,
): Promise<UploadMetricSummary> {
  return parseEnvelope(
    uploadMetricSummarySchema,
    await apiRequest<unknown>(`/api/v1/system_admin/upload_metrics/summary${query}`),
  );
}

export async function fetchUploadMetricTimeseries(
  query: string,
): Promise<UploadMetricTimeseries[]> {
  const response = await apiRequest<unknown>(
    `/api/v1/system_admin/upload_metrics/timeseries${query}`,
  );
  return z.object({ data: z.array(uploadMetricTimeseriesSchema) }).parse(response).data;
}

const managedMembershipSchema = membershipSchema.omit({ organization: true }).extend({
  id: z.number(),
  user_id: z.number(),
  display_name: z.string(),
  email: z.string().nullable(),
  discord_username: z.string().nullable().optional(),
});

export type ManagedMembership = z.infer<typeof managedMembershipSchema>;

function systemMembershipsPath(organizationId: number) {
  return `/api/v1/system_admin/organizations/${organizationId}/memberships`;
}

export async function fetchSystemMemberships(
  organizationId: number,
  query: string,
  signal: AbortSignal,
) {
  const response = await apiRequest<unknown>(
    `${systemMembershipsPath(organizationId)}${query}`,
    { signal },
  );
  return z
    .object({ data: z.array(managedMembershipSchema), meta: adminMetaSchema })
    .parse(response);
}

export async function updateSystemMembership(
  organizationId: number,
  id: number,
  membership: { role?: ManagedMembership["role"]; status?: "active" | "suspended" },
) {
  const response = await apiRequest<unknown>(
    `${systemMembershipsPath(organizationId)}/${id}`,
    {
      method: "PATCH",
      body: { membership },
    },
  );
  return z.object({ data: managedMembershipSchema }).parse(response).data;
}
