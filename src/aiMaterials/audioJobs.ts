import { z } from "zod";
import { apiRequest } from "../api/client";
import type { DriveItem } from "../api/schemas";
import type { BrowserVadResult } from "./browserVad";

export const DRIVE_ITEM_MIME = "application/x-mitsubachi-drive-items";
export const MAX_AUDIO_SOURCES = 20;
const audioExtensions = /^(mp3|wav|flac)$/i;

export const audioFileAccept = ".mp3,.wav,.flac";
export const isSupportedAudioFile = (file: File) =>
  audioExtensions.test(file.name.match(/\.([^.]+)$/)?.[1] ?? "");

export function isAudioItem(item: DriveItem) {
  return (
    item.item_type === "file" &&
    audioExtensions.test(item.extension ?? "") &&
    (!item.content_type ||
      item.content_type === "application/octet-stream" ||
      item.content_type.startsWith("audio/"))
  );
}

const jobSchema = z.object({
  id: z.number(),
  source_id: z.number(),
  source_name: z.string().optional(),
  state: z.enum(["queued", "running", "completed", "failed"]),
  error_code: z.string().nullable(),
  output_folder_id: z.number().nullable(),
  processing_options: z
    .object({
      detection: z.enum(["silence", "browser_vad"]).optional(),
      transcription: z.enum(["none", "browser", "cloud"]),
      gemini: z.boolean(),
    })
    .nullish(),
  split_stage: z.enum(["detecting", "generating"]).nullish(),
  browser_vad_pending: z.boolean().optional(),
  generated_count: z.number().optional(),
  analyzed_count: z.number().optional(),
  transcribed_count: z.number().optional(),
  naming_count: z.number().optional(),
  failed_count: z.number().optional(),
  analysis_running: z.boolean().optional(),
  collection_review: z
    .object({
      state: z.enum([
        "waiting",
        "running",
        "applying",
        "succeeded",
        "failed",
        "skipped",
      ]),
      error_code: z.string().nullable(),
    })
    .nullish(),
});

export type AudioJob = z.infer<typeof jobSchema>;

export async function queueAudioJobs(
  organizationId: number,
  ids: number[],
  destination: number | null,
  submission: string,
  browserVad?: Record<number, BrowserVadResult>,
  organize = false,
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
        ...(organize ? { organize: true } : {}),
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

export type AudioOrganizingOptions = {
  detection: "silence" | "browser_vad";
  transcription: "none" | "browser" | "cloud";
  gemini: boolean;
};

export async function retryAudioSplit(organizationId: number, jobId: number) {
  await apiRequest(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs/${jobId}/retry_split`,
    { method: "POST" },
  );
}

export async function retryAudioCollection(organizationId: number, jobId: number) {
  await apiRequest(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs/${jobId}/retry_collection_review`,
    { method: "POST" },
  );
}

export async function completeBrowserVad(
  organizationId: number,
  jobId: number,
  result: BrowserVadResult | null,
) {
  const reply = await apiRequest(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs/${jobId}/complete_browser_vad`,
    { method: "POST", body: result ? { browser_vad: result } : { failed: true } },
  );
  return z.object({ data: jobSchema }).parse(reply).data;
}
