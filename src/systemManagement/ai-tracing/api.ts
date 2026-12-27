import { z } from "zod";
import { apiRequest, apiUrl } from "../../api/client";
import type { ContentPart } from "./labels";

const base = "/api/v1/system_admin";
const count = z.number().nullish();
const text = z.string().nullish();
const meta = z.object({
  current_page: z.number(),
  per_page: z.number(),
  total_count: z.number(),
  total_pages: z.number(),
});

const statuses = z.object({
  provider_http: count,
  provider_state: text,
  provider_state_absent: z.boolean().nullish(),
  gateway_http: count,
  gateway_verdict: text,
  failure_code: text,
  failure_class: text,
  adoption: text,
});
const requestRow = z.object({
  key: z.string(),
  recorded_at: z.string(),
  operation: z.string(),
  stage: text,
  provider: text,
  model: text,
  organization: z.object({ id: z.number(), name: z.string() }).nullable(),
  gateway_request_id: text,
  provider_request_id: text,
  sent_at: text,
  responded_at: text,
  elapsed_ms: count,
  elapsed_basis: text,
  input_tokens: count,
  output_tokens: count,
  statuses,
  // 同じGatewayリクエストの中で何回目の呼び出しか。文章系だけが持つ。
  gateway_call: z.object({ position: z.number(), count: z.number() }).nullish(),
  job_count: z.number(),
  jobs: z.array(
    z.object({
      id: z.number(),
      source_id: z.number(),
      source_name: z.string(),
      outcome: z.string(),
    }),
  ),
});
export type AiRequestRow = z.infer<typeof requestRow>;

const facts = z.record(z.string(), z.unknown());
const scalars = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);
const availability = z.object({
  available: z.boolean(),
  reason: text,
  bytes: count,
  characters: count,
  expires_at: text,
  expired_at: text,
});
const audioPart = z.object({
  sent_start_ms: z.number(),
  sent_end_ms: z.number(),
  source_start_ms: z.number(),
  source_end_ms: z.number(),
});
const audioBatch = z.object({
  batch_id: z.number(),
  audio_job_id: count,
  source_id: count,
  source_name: text,
  source_deleted: z.boolean(),
  state: text,
  attempts: count,
  parts: z.array(audioPart),
});
export type AudioBatch = z.infer<typeof audioBatch>;
const recovery = z.object({
  provider_state: text,
  pieces_before: count,
  pieces_after: count,
  repetitions: z.array(
    z.object({
      first_index: z.number(),
      last_index: z.number(),
      pattern_words: z.number(),
      repeats: z.number(),
      removed_words: z.number(),
      timed_words: z.number(),
      short_words: z.number(),
      reasons: z.array(z.string()),
      provider_start_ms: count,
      provider_end_ms: count,
      batch_ids: z.array(z.number()),
    }),
  ),
  batches: z.array(
    z.object({
      batch_id: z.number(),
      words: count,
      status: z.string(),
      reasons: z.array(z.string()),
      missing: z.array(z.tuple([z.number(), z.number()])),
    }),
  ),
});
const requestDetail = requestRow.extend({
  validation: z
    .object({
      stage: text,
      detail: text,
      issues: z
        .array(
          z.object({
            path: text,
            code: text,
            expected: z.array(z.string()).nullish(),
          }),
        )
        .nullish(),
    })
    .nullable(),
  content: z.object({
    request: availability,
    raw: availability,
    parsed: availability,
    text: availability,
    // 部分採用を記録する前のサーバーは返さない。
    recovery: availability.default({ available: false, reason: "nothing_removed" }),
  }),
  recovery: recovery.nullish(),
  audio: z
    .object({
      request_ms: z.number(),
      unplaced_count: z.number(),
      batches: z.array(audioBatch),
    })
    .nullable(),
  dispatch: z.object({ id: z.string(), size: count }).nullable(),
  attempts: z.array(
    z.object({
      key: z.string(),
      recorded_at: z.string(),
      model: text,
      provider_status: count,
      verdict: text,
      failure_code: text,
      current: z.boolean(),
    }),
  ),
  events: z.array(
    z.object({
      id: z.number(),
      event: z.string(),
      operation: z.string(),
      audio_job_id: count,
      created_at: z.string(),
      details: facts,
    }),
  ),
});
export type AiRequestDetail = z.infer<typeof requestDetail>;

const content = z.object({
  available: z.boolean(),
  reason: text,
  expired_at: text,
  format: z.enum(["json", "text"]).optional(),
  content: z.string().optional(),
  basis: text,
  repetition: z
    .object({
      characters: z.number(),
      sentence_count: z.number(),
      distinct_sentence_count: z.number(),
      repeated: z.array(
        z.object({
          text: z.string(),
          count: z.number(),
          characters: z.number(),
          share_percent: z.number(),
        }),
      ),
    })
    .nullish(),
});
export type AiRequestContent = z.infer<typeof content>;

const jobRow = z.object({
  id: z.number(),
  outcome: z.string(),
  processing_mode: z.string(),
  submission_id: z.string(),
  organization: z.object({ id: z.number(), name: z.string() }),
  user: z.object({ id: z.number(), name: text, email: text }),
  source: z.object({ id: z.number(), name: z.string(), deleted: z.boolean() }),
  started_at: z.string(),
  finished_at: text,
  elapsed_ms: count,
  source_duration_ms: count,
  segment_count: z.number(),
  error_code: text,
});
export type AiJobRow = z.infer<typeof jobRow>;

const stage = z.object({
  key: z.string(),
  status: z.string(),
  reason: text,
  blocked_by: text,
  started_at: text,
  finished_at: text,
  next_attempt_at: text,
  counts: z
    .record(z.string(), z.union([z.number(), z.boolean(), z.string()]))
    .nullish(),
});
export type AiJobStage = z.infer<typeof stage>;
const conditions = z.object({
  requested: z.object({
    source: z.enum(["recorded", "job_snapshot", "none"]),
    settings_given: z.boolean().nullable(),
    processing_mode: text,
    destination_id: count,
    organize: z.boolean().nullish(),
    browser_vad_supplied: z.boolean().nullish(),
    start_paused: z.boolean().nullish(),
    settings: scalars.nullable(),
  }),
  system: z.object({
    recorded: z.boolean(),
    policy: facts.nullable(),
    transcription: text,
    transcription_provider: text,
    text_correction: z.boolean().nullable(),
    proper_noun_correction: z.boolean().nullable(),
    auto_tagging: z.boolean().nullable(),
    collection_pipeline: text,
    audio_split: scalars.nullable(),
    split_limits: scalars.nullable(),
    batch_request: scalars.nullable(),
    refund_on_failure: z.boolean().nullable(),
  }),
  executed: z.object({
    transcription_methods: z.array(z.string()),
    transcription_models: z.array(z.string()),
    text_models: z.array(z.string()),
    decision_models: z.array(z.string()),
  }),
});
export type AiJobConditions = z.infer<typeof conditions>;
const jobDetail = jobRow.extend({
  output_folder: z
    .object({ id: z.number(), name: z.string(), deleted: z.boolean() })
    .nullable(),
  conditions,
  stages: z.array(stage),
  audio: facts,
  materials: z.object({
    total: z.number(),
    naming_only: z.boolean(),
    data: z.array(
      z.object({
        id: z.number(),
        position: z.number(),
        start_ms: z.number(),
        end_ms: z.number(),
        state: z.string(),
        drive_item_id: count,
        name: text,
        transcription_state: text,
        summary_state: text,
        error_code: text,
      }),
    ),
  }),
  batches: z.array(
    z.object({
      id: z.number(),
      position: z.number(),
      state: z.string(),
      attempts: z.number(),
      duration_ms: z.number(),
      segment_count: z.number(),
      next_attempt_at: text,
      quota_wait_ms: z.number(),
      request_key: text,
    }),
  ),
  events: z.array(
    z.object({
      id: z.number(),
      event: z.string(),
      operation: z.string(),
      created_at: z.string(),
      gateway_request_id: text,
      details: facts,
    }),
  ),
  event_count: z.number(),
  requests: z.array(requestRow),
});
export type AiJobDetail = z.infer<typeof jobDetail>;

const transcripts = z.object({
  data: z.array(
    z.object({
      id: z.number(),
      position: z.number(),
      start_ms: z.number(),
      end_ms: z.number(),
      transcript_missing: z.boolean().nullish(),
      assigned: text,
      text_model: text,
      corrected: text,
      changes: z.array(
        z.object({ start_ms: z.number(), before: z.string(), after: z.string() }),
      ),
      delivered: z.array(
        z.object({
          id: z.number(),
          start_ms: z.number(),
          text: z.string(),
          edited: z.boolean(),
        }),
      ),
    }),
  ),
  unassigned: z.object({
    word_count: z.number(),
    unplaced_count: z.number(),
    limit: z.number(),
    words: z.array(
      z.object({
        text: z.string(),
        bound_start_ms: z.number(),
        bound_end_ms: z.number(),
      }),
    ),
    unplaced: z.array(z.object({ request_key: z.string(), text: z.string() })),
  }),
  meta,
});
export type AiJobTranscripts = z.infer<typeof transcripts>;

export async function fetchAiRequests(query: string, signal?: AbortSignal) {
  return z
    .object({ data: z.array(requestRow), meta })
    .parse(await apiRequest(`${base}/ai_requests${query}`, { signal }));
}

export async function fetchAiRequest(key: string, signal?: AbortSignal) {
  const reply = await apiRequest(`${base}/ai_requests/${encodeURIComponent(key)}`, {
    signal,
  });
  return z.object({ data: requestDetail }).parse(reply).data;
}

const contentPath = (key: string, part: ContentPart) =>
  `${base}/ai_requests/${encodeURIComponent(key)}/content/${part}`;

export async function fetchAiRequestContent(
  key: string,
  part: ContentPart,
  signal?: AbortSignal,
) {
  const reply = await apiRequest(contentPath(key, part), { signal });
  return z.object({ data: content }).parse(reply).data;
}

export function aiRequestDownloadUrl(key: string, part: ContentPart) {
  return apiUrl(`${contentPath(key, part)}?download=1`);
}

export async function fetchAiJobs(query: string, signal?: AbortSignal) {
  return z
    .object({ data: z.array(jobRow), meta })
    .parse(await apiRequest(`${base}/ai_processing_jobs${query}`, { signal }));
}

export async function fetchAiJob(id: number, signal?: AbortSignal) {
  const reply = await apiRequest(`${base}/ai_processing_jobs/${id}`, { signal });
  return z.object({ data: jobDetail }).parse(reply).data;
}

export async function fetchAiJobTranscripts(
  id: number,
  page: number,
  signal?: AbortSignal,
) {
  return transcripts.parse(
    await apiRequest(`${base}/ai_processing_jobs/${id}/transcripts?page=${page}`, {
      signal,
    }),
  );
}
