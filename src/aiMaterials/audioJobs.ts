import { z } from "zod";
import { apiRequest } from "../api/client";
import type { DriveItem } from "../api/schemas";
import type { BrowserVadResult } from "./browserVad";
import type { BrowserRunFailure } from "./browserTranscription";

import { audioMode, audioModel } from "./audioRunSettings";
import { limitsSchema } from "./audioLimits";
import type { ProcessingMode } from "./audioPreferences";

export const DRIVE_ITEM_MIME = "application/x-mitsubachi-drive-items";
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

export const jobSchema = z.object({
  id: z.number(),
  source_id: z.number(),
  // 1回の開始操作と、それを始めた画面。返さない（更新前の）API のジョブはドライブから始めたもの。
  submission_id: z.string().nullish(),
  processing_mode: z.enum(["drive", "batch"]).optional(),
  // 一括処理で、ほかの音声の準備がそろうのを待っている。
  waiting_for_submission: z.boolean().optional(),
  source_name: z.string().optional(),
  state: z.enum(["queued", "running", "completed", "failed"]),
  error_code: z.string().nullable(),
  output_folder_id: z.number().nullable(),
  processing_options: z
    .object({
      detection: z.enum(["silence", "browser_vad"]).optional(),
      transcription: z.enum(["none", "browser", "cloud"]),
      gemini: z.boolean(),
      collection_pipeline: z.literal("two_stage").optional(),
      // ジョブ作成時の AI 利用ポリシー。無いのは無効。
      proper_noun_correction: z.boolean().optional(),
      mode: audioMode.optional(),
      model: audioModel.optional(),
      naming_only: z.boolean().optional(),
      keep_names: z.boolean().optional(),
      folder_mode: z.enum(["none", "original", "ai", "existing"]).optional(),
    })
    .nullish(),
  split_stage: z.enum(["detecting", "generating"]).nullish(),
  browser_run_state: z.enum(["active", "interrupted", "ended", "handed_off"]).nullish(),
  browser_vad_pending: z.boolean().optional(),
  split_limits: limitsSchema
    .pick({ max_source_duration_ms: true, max_segments: true })
    .nullish(),
  generated_count: z.number().optional(),
  analyzed_count: z.number().optional(),
  transcribed_count: z.number().optional(),
  naming_count: z.number().optional(),
  failed_count: z.number().optional(),
  analysis_running: z.boolean().optional(),
  analysis_waiting_for_quota: z.boolean().optional(),
  // Work held until an AI quota recovers. It resumes by itself.
  quota_wait: z
    .object({
      stages: z.array(z.enum(["transcription", "naming", "review"])),
      resumes_at: z.string(),
    })
    .nullish(),
  // 利用枠の回復待ちを取り消した工程が残っている。失敗ではなく、再開できる。
  quota_wait_cancelled: z.boolean().optional(),
  transcription_retryable: z.boolean().nullish(),
  failure: z
    .object({
      stage: z.enum(["detection", "split", "transcription", "summary", "collection"]),
      code: z.string(),
      retryable: z.boolean(),
    })
    .nullish(),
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
      resumes_at: z.string().nullish(),
      // 終わった段階だけが届く。途中の本文や名前は、確定するまで届かない。
      text_completed: z.boolean().optional(),
      station_names: z.enum(["completed", "skipped"]).nullish(),
    })
    .nullish(),
});

export type AudioJob = z.infer<typeof jobSchema>;

// 組織の全員の処理を閲覧するシステム管理者にだけ届く。operable は、本人の所属で始めていて操作もできる処理か。
export const jobOriginShape = {
  started_by: z.object({ id: z.number(), name: z.string() }).optional(),
  operable: z.boolean().optional(),
};

const organizationJobSchema = jobSchema.extend({
  ...jobOriginShape,
  started_at: z.string().optional(),
});

// 素材整理（二段階）で、文字起こしの後に進む工程。
export const collectionStages = [
  "文章補正・内容整理",
  "固有名詞補正",
  "素材整理・命名反映",
] as const;

// 次に終わる工程の番号（collectionStages の順）。すべて終わっていれば 3。
// 反映中・完了なら、途中の記録が無くても（旧形式で処理したジョブなど）前の工程は終わっている。
export function collectionStage(job: AudioJob) {
  const review = job.collection_review;
  if (review?.state === "succeeded") return 3;
  if (review?.state === "applying") return 2;
  if (!review?.text_completed) return 0;
  return review.station_names || !job.processing_options?.proper_noun_correction
    ? 2
    : 1;
}

export async function queueAudioJobs(
  organizationId: number,
  ids: number[],
  destination: number | null,
  submission: string,
  browserVad?: Record<number, BrowserVadResult>,
  organize = false,
  settings?: AudioRunRequest,
  browserLease?: string,
  startPaused?: boolean,
  signal?: AbortSignal,
) {
  const reply = await apiRequest<unknown>(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs`,
    {
      method: "POST",
      signal,
      body: {
        source_ids: ids,
        destination_id: destination,
        submission_id: submission,
        browser_vad: browserVad,
        settings,
        browser_lease: browserLease,
        start_paused: startPaused,
        ...(organize ? { organize: true } : {}),
      },
    },
  );
  return z.object({ data: z.array(jobSchema) }).parse(reply).data;
}

export async function fetchAudioJobs(
  organizationId: number,
  submission?: string,
  signal?: AbortSignal,
  mode: ProcessingMode = "drive",
) {
  const params = new URLSearchParams({ processing_mode: mode });
  if (submission) params.set("submission_id", submission);
  const reply = await apiRequest<unknown>(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs?${params}`,
    { signal },
  );
  return z.object({ data: z.array(jobSchema) }).parse(reply).data;
}

// システム管理者が閲覧する、組織の全員のジョブ（新しい順）。続きは next_before を before に渡して読む。
export async function fetchOrganizationAudioJobs(
  organizationId: number,
  mode: ProcessingMode,
  before: number | null,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ scope: "organization", processing_mode: mode });
  if (before !== null) params.set("before", String(before));
  const reply = await apiRequest<unknown>(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs?${params}`,
    { signal },
  );
  return z
    .object({
      data: z.array(organizationJobSchema),
      meta: z.object({ next_before: z.number().nullish() }).optional(),
    })
    .parse(reply);
}

export type AudioOrganizingOptions = {
  detection: "silence" | "browser_vad";
  transcription: "none" | "browser" | "cloud";
  gemini: boolean;
  // 内容に合う既存のフォルダへの振り分け（canPlaceByContent で読む）。
  content_placement?: boolean;
};

export async function retryAudioSplit(organizationId: number, jobId: number) {
  await apiRequest(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs/${jobId}/retry_split`,
    { method: "POST" },
  );
}

export async function retryAudioTranscription(organizationId: number, jobId: number) {
  await apiRequest(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs/${jobId}/retry_transcription`,
    { method: "POST" },
  );
}

// 利用枠の回復待ちを取り消す。完了した工程と素材は残り、後から再開できる。
export async function cancelAudioQuotaWait(organizationId: number, jobId: number) {
  await apiRequest(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs/${jobId}/cancel_quota_wait`,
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
  browserLease?: string,
  signal?: AbortSignal,
) {
  const reply = await apiRequest(
    `/api/v1/organizations/${organizationId}/ai_audio_jobs/${jobId}/complete_browser_vad`,
    {
      method: "POST",
      signal,
      body: {
        browser_lease: browserLease,
        ...(result ? { browser_vad: result } : { failed: true }),
      },
    },
  );
  return z.object({ data: jobSchema }).parse(reply).data;
}

export type AudioRunRequest = {
  scope: "split" | "transcription" | "full";
  mode: z.infer<typeof audioMode> | null;
  model: z.infer<typeof audioModel> | null;
  routing: boolean;
  naming_only?: true;
  keep_names?: true;
  folder_mode?: "none" | "original" | "ai" | "existing";
};

export async function transitionBrowserRun(
  org: number,
  job: number,
  transition: "resume" | "pause" | "end" | "heartbeat",
  token: string,
  replacement?: Pick<AudioRunRequest, "mode" | "model">,
  signal?: AbortSignal,
  failure?: BrowserRunFailure,
) {
  const response = await apiRequest(
    `/api/v1/organizations/${org}/ai_audio_jobs/${job}/browser_run`,
    {
      method: "POST",
      signal,
      body: { transition, browser_lease: token, ...replacement, failure },
    },
  );
  return z.object({ data: jobSchema }).parse(response).data;
}

// The time a quota wait resumes, for people: today shows only the time.
export function quotaResumeLabel(resumesAt: string, now = new Date()) {
  const at = new Date(resumesAt);
  const sameDay = at.toDateString() === now.toDateString();
  return at.toLocaleString(
    "ja-JP",
    sameDay
      ? { hour: "2-digit", minute: "2-digit" }
      : { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" },
  );
}
