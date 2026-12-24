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
      proper_noun_correction: true,
    },
    generated_count: 3,
    failed_count: 1,
    ...overrides,
  } as AudioJob;
}

const prerequisiteFailed = {
  state: "failed",
  error_code: "review_prerequisite_failed",
  text_completed: false,
  station_names: null,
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
  expect(failure).toMatchObject({ label: "文章補正・内容整理", retryable: true });
});

it.each([
  [{ text_completed: true, station_names: null }, "固有名詞補正"],
  [{ text_completed: true, station_names: "completed" }, "素材整理・命名反映"],
  [{ text_completed: true, station_names: "skipped" }, "素材整理・命名反映"],
] as const)("names the stage that stopped: %o", (progress, label) => {
  const failure = audioJobFailure(
    job({
      failed_count: 0,
      collection_review: {
        state: "failed",
        error_code: "review_provider_failed",
        ...progress,
      },
    }),
  );
  expect(failure).toMatchObject({ label, retryable: true });
});
