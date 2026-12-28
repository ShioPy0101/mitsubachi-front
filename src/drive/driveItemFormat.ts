import { ApiError } from "../api/errors";
import type { DriveItem } from "../api/schemas";

export function isFile(item: DriveItem) {
  return item.item_type === "file";
}

export function displayName(item: DriveItem) {
  if (item.item_type === "directory" || !item.extension) return item.name;
  return `${item.name}.${item.extension}`;
}

export function formatDate(value?: string) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("ja-JP", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function formatSize(value?: number | null) {
  if (value === undefined || value === null) return "-";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

export function isNameConflict(error: unknown) {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    (error.code === "duplicate_name" || error.code === "name_conflict")
  );
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "処理に失敗しました。";
}
