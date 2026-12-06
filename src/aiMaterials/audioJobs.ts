import { z } from "zod";
import { apiRequest } from "../api/client";
import type { DriveItem } from "../api/schemas";
import type { BrowserVadResult } from "./browserVad";

export const DRIVE_ITEM_MIME = "application/x-mitsubachi-drive-items";
export const MAX_AUDIO_SOURCES = 20;
const audioExtensions = /^(mp3|wav|flac)$/i;

export function isAudioItem(item: DriveItem) {
  return (
    item.item_type === "file" &&
    audioExtensions.test(item.extension ?? "") &&
    (!item.content_type ||
      item.content_type === "application/octet-stream" ||
      item.content_type.startsWith("audio/"))
  );
}

export function isLocalAudio(file: File) {
  return file.size > 0 && audioExtensions.test(file.name.split(".").pop() ?? "");
}

const driveDrop = z.object({
  organizationId: z.number().int().positive(),
  itemIds: z.array(z.number().int().positive()),
});

export function readAudioDrop(transfer: DataTransfer, organizationId: number) {
  const raw = transfer.getData(DRIVE_ITEM_MIME);
  if (raw || Array.from(transfer.types).includes(DRIVE_ITEM_MIME)) {
    try {
      const result = driveDrop.parse(JSON.parse(raw) as unknown);
      return {
        kind: "drive" as const,
        ids:
          result.organizationId === organizationId ? [...new Set(result.itemIds)] : [],
      };
    } catch {
      return { kind: "drive" as const, ids: [] };
    }
  }
  return { kind: "local" as const, files: Array.from(transfer.files) };
}

const jobSchema = z.object({
  id: z.number(),
  source_id: z.number(),
  source_name: z.string().optional(),
  state: z.enum(["queued", "running", "completed", "failed"]),
  error_code: z.string().nullable(),
  output_folder_id: z.number().nullable(),
});

export type AudioJob = z.infer<typeof jobSchema>;

export async function queueAudioJobs(
  organizationId: number,
  ids: number[],
  destination: number | null,
  submission: string,
  browserVad?: Record<number, BrowserVadResult>,
) {
  const reply = await apiRequest<unknown>(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs`,
    {
      method: "POST",
      body: {
        source_ids: ids,
        destination_id: destination,
        submission_id: submission,
        browser_vad: browserVad,
      },
    },
  );
  return z.object({ data: z.array(jobSchema) }).parse(reply).data;
}

export async function fetchAudioJobs(organizationId: number, submission?: string) {
  const query = submission ? `?submission_id=${encodeURIComponent(submission)}` : "";
  const reply = await apiRequest<unknown>(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs${query}`,
  );
  return z.object({ data: z.array(jobSchema) }).parse(reply).data;
}
