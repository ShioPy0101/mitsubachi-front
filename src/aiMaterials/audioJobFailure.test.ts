import { expect, it } from "vitest";
import { audioJobFailure } from "./audioJobFailure";
import type { AudioJob } from "./audioJobs";

function job(overrides: Partial<AudioJob>): AudioJob {
  return {
    id: 4,
    source_id: 14,
    source_name: "source.mp3",
    destination_id: null,
    output_folder_id: 15,
    state: "completed",
    error_code: null,
    split_stage: null,
    processing_options: {
      detection: "browser_vad",
      transcription: "cloud",
      gemini: true,
      mode: "server",
      model: "auto",
      collection_pipeline: "two_stage",
    },
    generated_count: 3,
    failed_count: 1,
    ...overrides,
  } as AudioJob;
}

const prerequisiteFailed = {
  state: "failed",
  error_code: "review_prerequisite_failed",
  syntax_count: 0,
} as AudioJob["collection_review"];

it("reports the failed transcription batch, not the collection review it blocked", () => {
  const failure = audioJobFailure(
    job({ collection_review: prerequisiteFailed, transcription_retryable: true }),
  );
  expect(failure).toMatchObject({ label: "文字起こし", retryable: true });
});

it("does not offer a retry when the blocking transcription failure is permanent", () => {
  const failure = audioJobFailure(
    job({ collection_review: prerequisiteFailed, transcription_retryable: false }),
  );
  expect(failure).toMatchObject({ label: "文字起こし", retryable: false });
});

it("reports the collection review once every transcription batch has succeeded", () => {
  const failure = audioJobFailure(
    job({ collection_review: prerequisiteFailed, transcription_retryable: null }),
  );
  expect(failure).toMatchObject({ label: "構文補正", retryable: true });
});
