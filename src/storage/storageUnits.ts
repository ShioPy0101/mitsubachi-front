import { z } from "zod";

import { driveKeys } from "../drive/api";

// 保存容量の 1 GB は10億バイト。AI利用ポリシーの入力と使用量の表示は、必ずこの定義を通す。
export const bytesPerGigabyte = 1_000_000_000;
const bytesPerMegabyte = 1_000_000;

// 上限の null は無制限。ゴミ箱は使用量の内数で、足し合わせない。
export const storageUsageSchema = z.object({
  storage_limit_bytes: z.number().nullable(),
  storage_used_bytes: z.number(),
  storage_trash_bytes: z.number(),
});
// ドライブの一覧の下に置き、ファイルをまとめて再取得する操作で使用量も更新されるようにする。
export const storageUsageKey = (organizationId: number | null) =>
  [...driveKeys.all(organizationId), "storage-usage"] as const;
export type StorageUsage = z.infer<typeof storageUsageSchema>;

const oneDecimal = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 1 });

export function formatStorage(bytes: number) {
  // 四捨五入で「0 GB」になる量は、ファイルがあることが分かるように MB で表す。
  if (bytes > 0 && bytes < bytesPerGigabyte / 10) {
    const megabytes = bytes / bytesPerMegabyte;
    return megabytes < 0.1 ? "0.1 MB 未満" : `${oneDecimal.format(megabytes)} MB`;
  }
  return `${oneDecimal.format(bytes / bytesPerGigabyte)} GB`;
}

// 上限の表示は丸めない。設定した値と違って見えると、どちらが正しいか分からないため。
export function formatStorageLimit(bytes: number | null) {
  if (bytes === null) return "無制限";
  return `${bytesToGigabytes(bytes).toLocaleString("ja-JP", { maximumFractionDigits: 9 })} GB`;
}

export function bytesToGigabytes(bytes: number) {
  return bytes / bytesPerGigabyte;
}

export function gigabytesToBytes(gigabytes: number) {
  return Math.round(gigabytes * bytesPerGigabyte);
}

// 上限 0・無制限は比率を持たない。上限を下げて超えた状態は、100%を超える値のまま出す。
export function formatStoragePercent(used?: number, limit?: number | null) {
  if (used === undefined || !limit) return "—";
  return `${Math.floor((used / limit) * 100)}%`;
}

export function storageDetails(usage: Partial<StorageUsage>) {
  const { storage_used_bytes: used, storage_limit_bytes: limit } = usage;
  if (used === undefined || limit === undefined) return [];
  return [
    {
      label: "使用容量",
      value: `${formatStorage(used)}（うちゴミ箱 ${formatStorage(usage.storage_trash_bytes ?? 0)}）`,
    },
    { label: "保存容量の上限", value: formatStorageLimit(limit) },
    { label: "使用率", value: formatStoragePercent(used, limit) },
  ];
}
