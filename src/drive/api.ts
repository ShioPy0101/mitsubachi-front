import { apiFetch, apiRequest, apiUrl, getCsrfToken } from "../api/client";
import { parseApiError } from "../api/errors";
import { observeServiceResponse } from "../serviceStatus/serviceStatus";
import { z } from "zod";
import {
  driveItemSchema,
  driveItemsSchema,
  driveSearchResponseSchema,
  driveItemNameCheckSchema,
  type DriveItem,
} from "../api/schemas";

export const driveKeys = {
  all: (organizationId: number | null) => ["drive-items", organizationId] as const,
  list: (organizationId: number | null, parentId: number | null) =>
    [...driveKeys.all(organizationId), "list", { parentId }] as const,
  detail: (organizationId: number | null, id: number) =>
    [...driveKeys.all(organizationId), "detail", id] as const,
  trash: (organizationId: number | null) =>
    [...driveKeys.all(organizationId), "trash"] as const,
};

function drivePath(organizationId: number | null, suffix = "") {
  if (organizationId == null) return `/api/v1/drive_items${suffix}`;

  return `/api/v1/organizations/${organizationId}/drive_items${suffix}`;
}

export async function fetchDriveItems(
  organizationId: number | null,
  parentId: number | null,
): Promise<DriveItem[]> {
  const query =
    parentId === null ? "" : `?parent_id=${encodeURIComponent(String(parentId))}`;
  return driveItemsSchema.parse(
    await apiRequest<unknown>(`${drivePath(organizationId)}${query}`),
  );
}

export type DriveItemNameCheck = {
  available: boolean;
  name: string;
  filename: string;
  parent_id: number | null;
  extension: string | null;
  conflict: {
    field?: string;
    conflicting_name?: string;
    duplicate_kind?: string;
    suggested_name?: string;
    suggested_filename?: string;
  } | null;
};

export async function checkDriveItemName(input: {
  organizationId: number | null;
  name: string;
  itemType: "file" | "directory";
  parentId: number | null;
  extension?: string;
}): Promise<DriveItemNameCheck> {
  const params = new URLSearchParams({
    name: input.name,
    item_type: input.itemType,
  });
  if (input.parentId !== null) params.set("parent_id", String(input.parentId));
  if (input.extension) params.set("extension", input.extension);

  return driveItemNameCheckSchema.parse(
    await apiRequest<unknown>(
      `${drivePath(input.organizationId, "/check_name")}?${params}`,
    ),
  );
}

export async function searchDriveItems(input: {
  organizationId: number | null;
  uploadSessionId?: string;
  onRequestId?: (requestId: string) => void;
  query: string;
  parentId: number | null;
  scope: "current" | "organization";
  page?: number;
  // 指定すると、名前の代わりにタグで検索する。id があれば、query によらずそのタグだけに一致する。
  tag?: { id: number | null };
}) {
  const params = new URLSearchParams({
    q: input.query,
    scope: input.scope,
    page: String(input.page ?? 1),
    per_page: "50",
  });
  if (input.tag) {
    params.set("target", "tag");
    if (input.tag.id !== null) params.set("tag_id", String(input.tag.id));
  }
  if (input.scope === "current" && input.parentId !== null) {
    params.set("parent_id", String(input.parentId));
  }
  return driveSearchResponseSchema.parse(
    await apiRequest<unknown>(
      `${drivePath(input.organizationId, "/search")}?${params.toString()}`,
    ),
  );
}

export async function fetchDriveItem(
  organizationId: number | null,
  id: number,
): Promise<DriveItem> {
  return driveItemSchema.parse(
    await apiRequest<unknown>(drivePath(organizationId, `/${id}`)),
  );
}

const audioItemReference = z.object({ id: z.number(), name: z.string() });
const audioInterval = audioItemReference.extend({
  start_ms: z.number().nonnegative(),
  end_ms: z.number().nonnegative(),
});
const audioSplitRelations = z.object({
  source: audioInterval.nullable(),
  runs: z.array(
    z.object({
      id: z.number(),
      created_at: z.string(),
      folder: audioItemReference.nullable(),
      segments: z.array(audioInterval),
    }),
  ),
  next_page: z.number().nullable(),
});

export type AudioSplitInterval = z.infer<typeof audioInterval>;

export async function fetchAudioSplitRelations(
  organizationId: number | null,
  itemId: number,
  page: number,
  signal: AbortSignal,
) {
  const reply = await apiRequest(
    drivePath(organizationId, `/${itemId}/audio_split_relations?page=${page}`),
    { signal },
  );
  return z.object({ data: audioSplitRelations }).parse(reply).data;
}

export async function fetchTrash(organizationId: number | null): Promise<DriveItem[]> {
  return driveItemsSchema.parse(
    await apiRequest<unknown>(drivePath(organizationId, "/trash")),
  );
}

export function createDirectory(input: {
  organizationId: number | null;
  name: string;
  parentId: number | null;
  uploadSessionId?: string;
  clientUploadId?: string;
}) {
  return apiRequest<DriveItem>(drivePath(input.organizationId), {
    method: "POST",
    headers: uploadHeaders(input),
    body: {
      name: input.name,
      item_type: "directory",
      parent_id: input.parentId,
    },
  });
}

export type UploadProgress = {
  loaded: number;
  total?: number;
  percent?: number;
};

export type UploadResolutionPolicy =
  | {
      category: "duplicate_name";
      resolution: "skip" | "auto_rename";
      scope: "item" | "batch";
      itemKey?: string;
      operationId?: string;
    }
  | Record<string, "skip" | "auto_rename">;

export type RestoreConflictResolution =
  | "restore"
  | "rename"
  | "trash_existing"
  | "select_destination"
  | "restore_to_root"
  | "skip";

export type RestorePreviewRequestItem = {
  itemId: number;
  resolution: RestoreConflictResolution;
  destinationParentId?: number | null;
  expectedName?: string | null;
  expectedExistingItemId?: number | null;
};

export type RestorePreviewItem = {
  itemId: number;
  itemType: "file" | "directory";
  restoreTargetId: number;
  conflictType:
    "none" | "name_conflict" | "missing_parent" | "name_conflict_and_missing_parent";
  parentExists: boolean;
  existingItemId: number | null;
  existingItemType?: "file" | "directory" | null;
  recommendedResolution: RestoreConflictResolution;
  autoRenamedName?: string | null;
  childrenCount: number;
  descendantConflictCount: number;
  before: {
    name: string;
    parentId: number | null;
    parentPath: string | null;
    state: string;
    restorable: boolean;
    reason: string | null;
  };
  after: {
    name: string | null;
    parentId: number | null;
    parentPath: string | null;
    restorable: boolean;
    resolution: RestoreConflictResolution;
    existingItemWillBePurged: boolean;
    existingItemWillBeTrashed?: boolean;
    existingItem?: {
      id: number;
      itemType: "file" | "directory";
      name: string;
      parentPath: string | null;
      purgeNote: string;
    } | null;
    state: string;
    impact: string;
  };
};

export type RestorePreviewResponse = {
  confirmationToken: string | null;
  items: RestorePreviewItem[];
  summary: {
    totalCount: number;
    conflictCount: number;
    restorableCount: number;
    skippedCount: number;
    renameCount: number;
    purgeExistingCount: number;
    trashExistingCount: number;
  };
};

export function uploadFile(input: {
  file: File;
  name: string;
  parentId: number | null;
  nameConflictAction?: "auto_rename";
  uploadPolicy?: UploadResolutionPolicy;
  organizeAfterUpload?: boolean;
  operationId?: string;
  signal?: AbortSignal;
  organizationId: number | null;
  uploadSessionId?: string;
  clientUploadId?: string;
  onRequestId?: (requestId: string) => void;
  onProgress?: (progress: UploadProgress) => void;
}) {
  if (!input.onProgress) {
    const form = new FormData();
    form.append("name", input.name);
    form.append("item_type", "file");
    if (input.parentId !== null) form.append("parent_id", String(input.parentId));
    appendUploadResolutionFields(form, input);
    form.append("file", input.file);
    return apiRequest<DriveItem>(drivePath(input.organizationId), {
      method: "POST",
      body: form,
      signal: input.signal,
      headers: uploadHeaders(input),
    });
  }

  return uploadFileWithProgress({ ...input, onProgress: input.onProgress });
}

export function uploadAiAudio(input: {
  organizationId: number;
  file: File;
  name: string;
  parentId: number | null;
  onProgress: (progress: UploadProgress) => void;
}) {
  return uploadFileWithProgress(
    input,
    `/api/v1/organizations/${input.organizationId}/ai_audio_uploads`,
  );
}

async function uploadFileWithProgress(
  input: {
    file: File;
    name: string;
    parentId: number | null;
    nameConflictAction?: "auto_rename";
    uploadPolicy?: UploadResolutionPolicy;
    organizeAfterUpload?: boolean;
    operationId?: string;
    signal?: AbortSignal;
    organizationId: number | null;
    uploadSessionId?: string;
    clientUploadId?: string;
    onProgress: (progress: UploadProgress) => void;
    onRequestId?: (requestId: string) => void;
  },
  path = drivePath(input.organizationId),
): Promise<DriveItem> {
  const form = new FormData();
  form.append("name", input.name);
  form.append("item_type", "file");
  if (input.parentId !== null) form.append("parent_id", String(input.parentId));
  appendUploadResolutionFields(form, input);
  form.append("file", input.file);

  const csrfToken = await getCsrfToken();
  const url = apiUrl(path);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    input.signal?.addEventListener("abort", abort, { once: true });

    xhr.upload.onprogress = (event) => {
      const total = event.lengthComputable ? event.total : undefined;
      input.onProgress({
        loaded: event.loaded,
        total,
        percent: total ? Math.round((event.loaded / total) * 100) : undefined,
      });
    };
    xhr.onload = () => {
      input.signal?.removeEventListener("abort", abort);
      const requestId = xhr.getResponseHeader("X-Request-ID");
      if (requestId) input.onRequestId?.(requestId);
      const body = parseJson(xhr.responseText);
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(driveItemSchema.parse(body));
        return;
      }
      observeServiceResponse(xhr.status, body);
      reject(parseApiError(xhr.status, body, url));
    };
    xhr.onerror = () => {
      input.signal?.removeEventListener("abort", abort);
      reject(new Error("アップロードに失敗しました。"));
    };
    xhr.onabort = () => {
      input.signal?.removeEventListener("abort", abort);
      reject(new DOMException("アップロードをキャンセルしました。", "AbortError"));
    };
    xhr.open("POST", url);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Accept", "application/json");
    xhr.setRequestHeader("X-CSRF-Token", csrfToken);
    if (input.uploadSessionId) {
      xhr.setRequestHeader("X-Upload-Session-ID", input.uploadSessionId);
    }
    if (input.clientUploadId) {
      xhr.setRequestHeader("X-Upload-ID", input.clientUploadId);
    }
    xhr.send(form);
  });
}

function uploadHeaders(input: { uploadSessionId?: string; clientUploadId?: string }) {
  const headers: Record<string, string> = {};
  if (input.uploadSessionId) headers["X-Upload-Session-ID"] = input.uploadSessionId;
  if (input.clientUploadId) headers["X-Upload-ID"] = input.clientUploadId;
  return Object.keys(headers).length > 0 ? headers : undefined;
}

function appendUploadResolutionFields(
  form: FormData,
  input: {
    nameConflictAction?: "auto_rename";
    uploadPolicy?: UploadResolutionPolicy;
    organizeAfterUpload?: boolean;
    operationId?: string;
  },
) {
  if (input.organizeAfterUpload) form.append("organize_after_upload", "true");
  if (input.uploadPolicy) {
    form.append("upload_policy", JSON.stringify(input.uploadPolicy));
  }
  if (input.nameConflictAction) {
    form.append("name_conflict_action", input.nameConflictAction);
  }
  if (input.operationId) form.append("operation_id", input.operationId);
}

export function renameDriveItem(input: {
  organizationId: number | null;
  id: number;
  name: string;
}) {
  return apiRequest<DriveItem>(drivePath(input.organizationId, `/${input.id}`), {
    method: "PATCH",
    body: { name: input.name },
  });
}

export function moveDriveItem(input: {
  organizationId: number | null;
  id: number;
  parentId: number | null;
}) {
  return apiRequest<{ data: DriveItem; request_id?: string }>(
    drivePath(input.organizationId, `/${input.id}/move`),
    {
      method: "PATCH",
      body: { parent_id: input.parentId },
    },
  );
}

export function deleteDriveItem(organizationId: number | null, id: number) {
  return apiRequest<{ message?: string }>(drivePath(organizationId, `/${id}`), {
    method: "DELETE",
  });
}

export function purgeDriveItem(organizationId: number | null, id: number) {
  return apiRequest<{ message?: string }>(drivePath(organizationId, `/${id}/purge`), {
    method: "DELETE",
  });
}

export function bulkPurge(organizationId: number | null, ids: number[]) {
  return apiRequest<{ message?: string }>(drivePath(organizationId, "/bulk_purge"), {
    method: "DELETE",
    body: { drive_item_ids: ids },
  });
}

export function restoreDriveItem(
  organizationId: number | null,
  id: number,
  confirmationToken?: string | null,
) {
  return apiRequest<DriveItem | { message?: string; restored_item_ids?: number[] }>(
    drivePath(organizationId, `/${id}/restore`),
    {
      method: "POST",
      body: confirmationToken ? { confirmation_token: confirmationToken } : undefined,
    },
  );
}

export function restorePreview(
  organizationId: number | null,
  id: number,
  items?: RestorePreviewRequestItem[],
) {
  return apiRequest<unknown>(drivePath(organizationId, `/${id}/restore_preview`), {
    method: "POST",
    body: items ? { items: restoreRequestItemsBody(items) } : undefined,
  }).then(normalizeRestorePreview);
}

export function bulkDelete(organizationId: number | null, ids: number[]) {
  return apiRequest<{ message?: string }>(drivePath(organizationId, "/bulk_delete"), {
    method: "POST",
    body: { drive_item_ids: ids },
  });
}

export function bulkRestore(
  organizationId: number | null,
  ids: number[],
  confirmationToken?: string | null,
) {
  return apiRequest<{ message?: string }>(drivePath(organizationId, "/bulk_restore"), {
    method: "POST",
    body: {
      drive_item_ids: ids,
      ...(confirmationToken ? { confirmation_token: confirmationToken } : {}),
    },
  });
}

export function bulkRestorePreview(
  organizationId: number | null,
  ids: number[],
  items?: RestorePreviewRequestItem[],
) {
  return apiRequest<unknown>(drivePath(organizationId, "/bulk_restore_preview"), {
    method: "POST",
    body: {
      drive_item_ids: ids,
      ...(items ? { items: restoreRequestItemsBody(items) } : {}),
    },
  }).then(normalizeRestorePreview);
}

export function bulkMove(
  organizationId: number | null,
  ids: number[],
  parentId: number | null,
) {
  return apiRequest<{ message?: string; organization_id?: number }>(
    drivePath(organizationId, "/bulk_move"),
    {
      method: "POST",
      body: { drive_item_ids: ids, parent_id: parentId },
    },
  );
}

export async function bulkDownload(
  organizationId: number | null,
  ids: number[],
  signal?: AbortSignal,
) {
  const response = await apiFetch(drivePath(organizationId, "/bulk_download"), {
    method: "POST",
    headers: {
      Accept: "application/zip, application/json",
      "Content-Type": "application/json",
      "X-CSRF-Token": await getCsrfToken(),
    },
    body: JSON.stringify({ drive_item_ids: ids }),
    signal,
  });

  if (
    !response.ok ||
    response.headers.get("Content-Type")?.includes("application/json")
  ) {
    const body: unknown = await response.json().catch(() => null);
    throw parseApiError(
      response.status,
      body,
      apiUrl(drivePath(organizationId, "/bulk_download")),
    );
  }

  if (!response.headers.get("Content-Type")?.includes("application/zip")) {
    throw new Error("サーバーの応答形式がZIPではありません。");
  }

  /*
   * 現行APIはPOSTレスポンスでZIP本体を返すため、暫定的にBlobへ展開する。
   * 大容量ZIPではブラウザメモリを消費するので、GET用download_url方式が必要。
   */
  await saveDownloadResponse(response, "mitsubachi-download.zip");
}

export async function downloadDriveItem(organizationId: number | null, id: number) {
  const path = drivePath(organizationId, `/${id}/download`);
  const response = await apiFetch(path, {
    headers: { Accept: "application/zip, application/octet-stream, */*" },
  });
  const contentType = response.headers.get("Content-Type") ?? "";

  if (!response.ok || contentType.includes("application/json")) {
    const body: unknown = await response.json().catch(() => null);
    throw parseApiError(response.status, body, apiUrl(path));
  }

  await saveDownloadResponse(response, "download");
}

export function previewUrl(organizationId: number | null, id: number) {
  return apiUrl(drivePath(organizationId, `/${id}/preview`));
}

export function thumbnailUrl(organizationId: number | null, id: number) {
  return apiUrl(drivePath(organizationId, `/${id}/thumbnail`));
}

export function streamUrl(organizationId: number | null, id: number) {
  return apiUrl(drivePath(organizationId, `/${id}/stream`));
}

// MP3 のシークの正確な再生専用ファイル。元の音声を読む波形・解析には streamUrl を使う。
export function playbackUrl(organizationId: number | null, id: number) {
  return apiUrl(drivePath(organizationId, `/${id}/playback`));
}

export function contentDispositionFilename(
  value: string | null,
  fallback = "mitsubachi-download.zip",
) {
  if (!value) return fallback;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(value)?.[1]?.trim();
  const plain = /filename=(?:"([^"]+)"|([^;]+))/i.exec(value);
  const candidate = encoded
    ? decodeFilename(encoded)
    : (plain?.[1] ?? plain?.[2]?.trim());
  return candidate ? candidate.replace(/[\\/:*?"<>|]/g, "_") : fallback;
}

function decodeFilename(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function saveDownloadResponse(response: Response, fallback: string) {
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = contentDispositionFilename(
      response.headers.get("Content-Disposition"),
      fallback,
    );
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

function restoreRequestItemsBody(items: RestorePreviewRequestItem[]) {
  return items.map((item) => ({
    item_id: item.itemId,
    resolution: item.resolution,
    destination_parent_id: item.destinationParentId,
    expected_name: item.expectedName,
    expected_existing_item_id: item.expectedExistingItemId,
  }));
}

export function normalizeRestorePreview(value: unknown): RestorePreviewResponse {
  const body = recordFrom(value);
  const items = Array.isArray(body.items) ? body.items.map(normalizeRestoreItem) : [];
  const summary = recordFrom(body.summary);
  return {
    confirmationToken: nullableStringFrom(
      body.confirmation_token ??
        body.confirmationToken ??
        body.preview_token ??
        body.previewToken,
    ),
    items,
    summary: {
      totalCount: numberFrom(summary.total_count ?? summary.totalCount),
      conflictCount: numberFrom(summary.conflict_count ?? summary.conflictCount),
      restorableCount: numberFrom(summary.restorable_count ?? summary.restorableCount),
      skippedCount: numberFrom(summary.skipped_count ?? summary.skippedCount),
      renameCount: numberFrom(summary.rename_count ?? summary.renameCount),
      purgeExistingCount: numberFrom(
        summary.purge_existing_count ?? summary.purgeExistingCount,
      ),
      trashExistingCount: numberFrom(
        summary.trash_existing_count ?? summary.trashExistingCount,
      ),
    },
  };
}

function normalizeRestoreItem(value: unknown): RestorePreviewItem {
  const item = recordFrom(value);
  const before = recordFrom(item.before);
  const after = recordFrom(item.after);
  const existingItem = recordFrom(after.existing_item ?? after.existingItem);
  return {
    itemId: numberFrom(item.item_id ?? item.itemId),
    itemType: (item.item_type ?? item.itemType) === "directory" ? "directory" : "file",
    restoreTargetId: numberFrom(item.restore_target_id ?? item.restoreTargetId),
    conflictType: restoreConflictTypeFrom(item.conflict_type ?? item.conflictType),
    parentExists: Boolean(item.parent_exists ?? item.parentExists),
    existingItemId:
      (item.existing_item_id ?? item.existingItemId) === null
        ? null
        : numberFrom(item.existing_item_id ?? item.existingItemId),
    existingItemType:
      (item.existing_item_type ?? item.existingItemType) === "directory"
        ? "directory"
        : (item.existing_item_type ?? item.existingItemType) === "file"
          ? "file"
          : null,
    recommendedResolution: restoreResolutionFrom(
      item.recommended_resolution ?? item.recommendedResolution,
    ),
    autoRenamedName:
      typeof item.auto_renamed_name === "string" ? item.auto_renamed_name : null,
    childrenCount: numberFrom(item.children_count ?? item.childrenCount),
    descendantConflictCount: numberFrom(
      item.descendant_conflict_count ?? item.descendantConflictCount,
    ),
    before: {
      name: stringFrom(before.name),
      parentId:
        (before.parent_id ?? before.parentId) === null
          ? null
          : numberFrom(before.parent_id ?? before.parentId),
      parentPath:
        (before.parent_path ?? before.parentPath) === null
          ? null
          : stringFrom(before.parent_path ?? before.parentPath),
      state: stringFrom(before.state),
      restorable: Boolean(before.restorable),
      reason: before.reason === null ? null : stringFrom(before.reason),
    },
    after: {
      name: after.name === null ? null : stringFrom(after.name),
      parentId:
        (after.parent_id ?? after.parentId) === null
          ? null
          : numberFrom(after.parent_id ?? after.parentId),
      parentPath:
        (after.parent_path ?? after.parentPath) === null
          ? null
          : stringFrom(after.parent_path ?? after.parentPath),
      restorable: Boolean(after.restorable),
      resolution: restoreResolutionFrom(after.resolution),
      existingItemWillBePurged: Boolean(
        after.existing_item_will_be_purged ?? after.existingItemWillBePurged,
      ),
      existingItemWillBeTrashed: Boolean(
        after.existing_item_will_be_trashed ?? after.existingItemWillBeTrashed,
      ),
      existingItem:
        (after.existing_item ?? after.existingItem) &&
        Object.keys(existingItem).length > 0
          ? {
              id: numberFrom(existingItem.id),
              itemType:
                (existingItem.item_type ?? existingItem.itemType) === "directory"
                  ? "directory"
                  : "file",
              name: stringFrom(existingItem.name),
              parentPath:
                (existingItem.parent_path ?? existingItem.parentPath) === null
                  ? null
                  : stringFrom(existingItem.parent_path ?? existingItem.parentPath),
              purgeNote: stringFrom(existingItem.purge_note ?? existingItem.purgeNote),
            }
          : null,
      state: stringFrom(after.state),
      impact: stringFrom(after.impact),
    },
  };
}

function restoreConflictTypeFrom(value: unknown): RestorePreviewItem["conflictType"] {
  if (
    value === "name_conflict" ||
    value === "missing_parent" ||
    value === "name_conflict_and_missing_parent"
  ) {
    return value;
  }
  return "none";
}

function restoreResolutionFrom(value: unknown): RestoreConflictResolution {
  if (
    value === "restore" ||
    value === "trash_existing" ||
    value === "select_destination" ||
    value === "restore_to_root" ||
    value === "skip"
  ) {
    return value;
  }
  return "rename";
}

function nullableStringFrom(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function recordFrom(value: unknown) {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringFrom(value: unknown) {
  return typeof value === "string" ? value : "";
}

function numberFrom(value: unknown) {
  return typeof value === "number" ? value : Number(value) || 0;
}

function parseJson(value: string) {
  if (!value) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return { error: value };
  }
}
