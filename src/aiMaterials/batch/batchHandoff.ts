import { z } from "zod";

import { driveItemSchema, type DriveItem } from "../../api/schemas";

const handoffSchema = z.object({
  batchHandoff: z.object({
    organizationId: z.number(),
    items: z.array(driveItemSchema),
  }),
});

// ドライブの音声を、履歴の state で素材整理AIに渡す。URL に載せないので、共有したリンクからは追加されない。
export function batchHandoffState(organizationId: number, items: DriveItem[]) {
  return { batchHandoff: { organizationId, items } };
}

// 別の組織の画面で作られた state は受け取らない。
export function readBatchHandoff(state: unknown, organizationId: number) {
  const handoff = handoffSchema.safeParse(state).data?.batchHandoff;
  return handoff?.organizationId === organizationId ? handoff.items : undefined;
}

// 端末のファイルは、履歴の state には載せられない（大きなファイルの写しを作る）ので、この画面の中だけで渡す。
let deviceFiles: { organizationId: number; files: File[] } | null = null;

export function handOffDeviceFiles(organizationId: number, files: File[]) {
  deviceFiles = { organizationId, files };
}

/** 一度だけ受け取れる。 */
export function takeDeviceFiles(organizationId: number) {
  const handoff = deviceFiles;
  deviceFiles = null;
  return handoff?.organizationId === organizationId ? handoff.files : [];
}
