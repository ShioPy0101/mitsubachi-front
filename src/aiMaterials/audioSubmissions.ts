import { z } from "zod";

import { apiRequest } from "../api/client";
import { jobOriginShape, jobSchema, type AudioRunRequest } from "./audioJobs";

// 一括処理型の開始と履歴。始めた後の素材ごとの操作は、ドライブと同じ ai_audio_jobs の API を使う。
const submissionSchema = z.object({
  submission_id: z.string(),
  started_at: z.string(),
  state: z.enum([
    "preparing",
    "processing",
    "interrupted",
    "completed",
    "completed_with_errors",
    "failed",
  ]),
  source_count: z.number(),
  completed_count: z.number(),
  failed_count: z.number(),
  // 生成した素材の件数（後から削除した分も含む）。返さない（更新前の）API では、素材の入口を出さない。
  material_count: z.number().optional(),
  ...jobOriginShape,
});
export type AudioSubmission = z.infer<typeof submissionSchema>;

const detailSchema = submissionSchema.extend({
  jobs: z.array(
    jobSchema.extend({ ...jobOriginShape, material_count: z.number().optional() }),
  ),
});
export type SubmissionJob = z.infer<typeof detailSchema>["jobs"][number];

const materialSchema = z.object({
  id: z.number(),
  // deleted（完全削除）と unavailable（別の組織へ移動）では、ファイルのIDと名前は届かない。
  drive_item_id: z.number().nullable(),
  name: z.string().nullable(),
  position: z.number(),
  start_ms: z.number(),
  end_ms: z.number(),
  state: z.enum(["available", "trashed", "deleted", "unavailable"]),
});
export type SubmissionMaterial = z.infer<typeof materialSchema>;

const materialPageSchema = z.object({
  data: z.array(materialSchema),
  meta: z.object({ next_after: z.number().nullable() }),
});

// 回数はテナント全体の値。limit が null なら上限なし、0 なら実行できない。
const usageSchema = z.object({
  limit: z.number().nullable(),
  used: z.number(),
  remaining: z.number().nullable(),
  resets_at: z.string(),
});
export type SubmissionUsage = z.infer<typeof usageSchema>;

const listSchema = z.object({
  data: z.array(submissionSchema),
  meta: z.object({ next_before: z.number().nullish() }),
  usage: usageSchema,
});

export const audioSubmissionKeys = {
  all: (org: number, actor?: number) => ["audio-submissions", org, actor] as const,
  list: (org: number, actor?: number) =>
    [...audioSubmissionKeys.all(org, actor), "list"] as const,
  detail: (org: number, actor: number | undefined, submission: string) =>
    [...audioSubmissionKeys.all(org, actor), "detail", submission] as const,
  materials: (
    org: number,
    actor: number | undefined,
    submission: string,
    job: number,
  ) => [...audioSubmissionKeys.all(org, actor), "materials", submission, job] as const,
};

const path = (org: number) => `/api/v1/organizations/${org}/ai_audio_submissions`;

export function submissionActive(submission: AudioSubmission) {
  return submission.state === "preparing" || submission.state === "processing";
}

export async function fetchAudioSubmissions(
  org: number,
  before: number | null,
  signal?: AbortSignal,
) {
  const query = before === null ? "" : `?before=${before}`;
  return listSchema.parse(await apiRequest(`${path(org)}${query}`, { signal }));
}

export async function fetchAudioSubmission(
  org: number,
  submission: string,
  signal?: AbortSignal,
) {
  const reply = await apiRequest(`${path(org)}/${submission}`, { signal });
  return z.object({ data: detailSchema }).parse(reply).data;
}

export async function fetchSubmissionMaterials(
  org: number,
  submission: string,
  job: number,
  after: number,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ job_id: String(job), after: String(after) });
  return materialPageSchema.parse(
    await apiRequest(`${path(org)}/${submission}/materials?${query}`, { signal }),
  );
}

export async function startAudioSubmission(
  org: number,
  input: {
    ids: number[];
    submission: string;
    settings: AudioRunRequest;
    browserLease?: string;
  },
  signal?: AbortSignal,
) {
  const reply = await apiRequest(path(org), {
    method: "POST",
    signal,
    body: {
      source_ids: input.ids,
      submission_id: input.submission,
      settings: input.settings,
      browser_lease: input.browserLease,
    },
  });
  return z.object({ data: detailSchema }).parse(reply).data.jobs;
}
