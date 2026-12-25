import { z } from "zod";
import { apiRequest } from "../api/client";
import type { BrowserTranscription } from "./browserTranscription";

const state = z.enum(["idle", "queued", "running", "succeeded", "failed"]);
const summary = z.object({
  filename_title: z.string().nullable().optional(),
  correction_status: z
    .enum(["applied", "not_applied", "non_transit"])
    .nullable()
    .optional(),
  summary: z.string(),
  category: z.string(),
  keywords: z.array(z.string()),
  entities: z.array(z.string()),
});
const analysis = z.object({
  transcription_state: state,
  summary_state: state,
  transcription_method: z.string().nullable(),
  transcription_model: z.string().nullable(),
  transcription: z.string().nullable(),
  transcription_invalid: z.boolean().optional(),
  corrected_transcription: z.string().nullable().optional(),
  collection_transcription: z.string().nullable().optional(),
  summary: summary.nullable(),
  summary_model: z.string().nullable(),
  error_code: z.string().nullable(),
  transcribed_at: z.string().nullish(),
  summarized_at: z.string().nullish(),
  // 人の編集を含む今の本文。時刻はファイルの先頭から。ファイルの解析情報（ai_analysis）だけが返す。
  sentences: z
    .array(
      z.object({
        start_ms: z.number(),
        end_ms: z.number(),
        text: z.string(),
        revision: z.number(),
        precise: z.boolean(),
      }),
    )
    .optional(),
});
const segment = z.object({
  id: z.number(),
  drive_item_id: z.number(),
  name: z.string(),
  start_ms: z.number(),
  end_ms: z.number(),
  analysis: analysis.nullable(),
});
const data = z.object({
  data: z.array(segment),
  available: z.object({
    browser_transcription: z.boolean(),
    transcription: z.boolean(),
    summary: z.boolean(),
  }),
});

const endpoint = (org: number, job: number) =>
  `/api/v1/organizations/${org}/ai_audio_jobs/${job}/analyses`;

export const driveAudioAnalysesKey = (org: number, job: number, actor?: number) =>
  ["drive-audio-analyses", org, actor, job] as const;

export async function fetchDriveAudioAnalyses(
  org: number,
  job: number,
  signal?: AbortSignal,
) {
  return data.parse(await apiRequest(endpoint(org, job), { signal }));
}

export type AudioAnalysisRequest =
  | {
      operation: "transcription" | "summary";
      segment_id: number;
      correct_transcription?: boolean;
    }
  | ({
      operation: "browser_transcription";
      browser_lease?: string;
      segment_id: number;
      correct_transcription?: boolean;
    } & BrowserTranscription);

export async function requestDriveAudioAnalysis(
  org: number,
  job: number,
  body: AudioAnalysisRequest,
  signal?: AbortSignal,
) {
  return z.object({ data: analysis }).parse(
    await apiRequest(endpoint(org, job), {
      method: "POST",
      body,
      signal,
    }),
  ).data;
}

export async function fetchDriveAudioDetails(org: number, item: number) {
  return z
    .object({ data: analysis.nullable() })
    .parse(
      await apiRequest(`/api/v1/organizations/${org}/drive_items/${item}/ai_analysis`),
    ).data;
}
