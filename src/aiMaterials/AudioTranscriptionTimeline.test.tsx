import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AudioTranscriptionTimeline } from "./AudioTranscriptionTimeline";
import {
  driveAudioAnalysesKey,
  fetchDriveAudioAnalyses,
} from "./driveAudioAnalysisApi";
import type { AudioJob } from "./audioJobs";
import { audioWaveformKey, loadAudioWaveform } from "./audioWaveform";

vi.mock("./driveAudioAnalysisApi", async (original) => ({
  ...(await original<typeof import("./driveAudioAnalysisApi")>()),
  fetchDriveAudioAnalyses: vi.fn(),
}));

vi.mock("./audioWaveform", async (original) => ({
  ...(await original<typeof import("./audioWaveform")>()),
  loadAudioWaveform: vi.fn(),
}));

const succeeded = {
  transcription_state: "succeeded",
  summary_state: "succeeded",
  transcription_method: "browser",
  transcription_model: null,
  transcription: "未補正の文章",
  corrected_transcription: "先に補正された文章",
  summarized_at: "2026-12-09T09:59:00Z",
  summary: null,
  summary_model: null,
  error_code: null,
} as const;
const usage = {
  organization_audio_ms: 0,
  membership_audio_ms: 0,
  organization: {},
  membership: {},
};

it.each(["browser", "cloud"] as const)(
  "shows %s segment progress on the source timeline and the most recently saved text",
  async (transcription) => {
    const job: AudioJob = {
      id: 4,
      source_id: 12,
      state: "completed",
      error_code: null,
      output_folder_id: 9,
      generated_count: 3,
      transcribed_count: 1,
      analysis_running: true,
      processing_options: { transcription, gemini: true },
    };
    const result: Awaited<ReturnType<typeof fetchDriveAudioAnalyses>> = {
      data: [
        {
          id: 1,
          drive_item_id: 30,
          name: "1",
          start_ms: 1200,
          end_ms: 2500,
          analysis: succeeded,
        },
        {
          id: 2,
          drive_item_id: 31,
          name: "2",
          start_ms: 5000,
          end_ms: 8500,
          analysis:
            transcription === "cloud"
              ? {
                  ...succeeded,
                  summary_state: "idle",
                  transcription_state: "running",
                  transcription: null,
                  corrected_transcription: null,
                }
              : null,
        },
        {
          id: 3,
          drive_item_id: 32,
          name: "3",
          start_ms: 10000,
          end_ms: 12500,
          analysis: null,
        },
      ],
      available: { browser_transcription: true, transcription: true, summary: false },
      usage: { daily: usage, monthly: usage },
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(audioWaveformKey(13, 4), {
      durationMs: 20_000,
      bucketMs: 5_000,
      peaks: Uint8Array.of(50, 10, 80, 0),
    });
    vi.mocked(fetchDriveAudioAnalyses).mockResolvedValue(result);
    const view = (currentJob: AudioJob, activeSegmentId?: number) => (
      <QueryClientProvider client={client}>
        <AudioTranscriptionTimeline
          organizationId={13}
          job={currentJob}
          activeSegmentId={activeSegmentId}
        />
      </QueryClientProvider>
    );
    const { rerender } = render(view(job, transcription === "browser" ? 2 : undefined));
    expect(await screen.findByText("現在処理中")).toBeVisible();
    expect(screen.getByText("0:05.0 – 0:08.5")).toBeVisible();
    expect(screen.getByText("0:02.5", { selector: "time" })).toBeVisible();
    expect(screen.getByText("先に補正された文章")).toBeVisible();
    expect(screen.queryByText("未補正の文章")).toBeNull();
    expect(screen.getByText("0:20")).toBeInTheDocument();
    const finished = {
      ...result,
      data: result.data.map((segment) =>
        segment.id === 3
          ? {
              ...segment,
              analysis: {
                ...succeeded,
                transcription: "後の区間の原文",
                corrected_transcription: "後で補正された文章",
                transcribed_at: "2026-12-09T10:00:00Z",
                summarized_at: "2026-12-09T10:01:00Z",
              },
            }
          : segment,
      ),
    };
    const transcribedOnly = {
      ...finished,
      data: finished.data.map((segment) =>
        segment.id === 3
          ? {
              ...segment,
              analysis: {
                ...succeeded,
                summary_state: "queued" as const,
                corrected_transcription: null,
                transcription: "後の区間の原文",
                transcribed_at: "2026-12-09T10:00:00Z",
              },
            }
          : segment,
      ),
    };
    vi.mocked(fetchDriveAudioAnalyses).mockResolvedValue(transcribedOnly);
    if (transcription === "browser") {
      void act(() => {
        client.setQueryData(driveAudioAnalysesKey(13, 4), transcribedOnly);
      });
    }
    const browserSegmentId = transcription === "browser" ? 2 : undefined;
    rerender(view({ ...job, transcribed_count: 2 }, browserSegmentId));
    expect(await screen.findByText("2 / 3 区間完了")).toBeVisible();
    expect(screen.getByText("0:12.5", { selector: "time" })).toBeVisible();
    expect(screen.getByText("0:05.0 – 0:08.5")).toBeVisible();
    expect(screen.getByText("先に補正された文章")).toBeVisible();
    expect(screen.queryByText("後の区間の原文")).toBeNull();
    vi.mocked(fetchDriveAudioAnalyses).mockResolvedValue(finished);
    rerender(view({ ...job, transcribed_count: 2, naming_count: 2 }, browserSegmentId));
    expect(await screen.findByText("後で補正された文章")).toBeVisible();
    expect(screen.getByText("直近の文字起こし")).toBeVisible();
    expect(screen.queryByText("先に補正された文章")).toBeNull();
  },
);

it("loads the original waveform during cloud processing before segments exist", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(fetchDriveAudioAnalyses).mockClear();
  vi.mocked(loadAudioWaveform).mockResolvedValueOnce({
    durationMs: 20_000,
    bucketMs: 5_000,
    peaks: Uint8Array.of(50, 10, 80, 0),
  });
  const job: AudioJob = {
    id: 4,
    source_id: 12,
    state: "running",
    split_stage: "generating",
    output_folder_id: 9,
    error_code: null,
    processing_options: { transcription: "cloud", gemini: false },
  };
  const { container } = render(
    <QueryClientProvider client={client}>
      <AudioTranscriptionTimeline organizationId={13} job={job} />
    </QueryClientProvider>,
  );

  expect(screen.getByText("波形を読み込み中")).toBeVisible();
  expect(await screen.findByText("0:20")).toBeInTheDocument();
  expect(container.querySelector(".audio-waveform-outside")).toBeInTheDocument();
  expect(screen.getByText("素材分割の完了を待っています。")).toBeVisible();
  expect(fetchDriveAudioAnalyses).not.toHaveBeenCalled();
  expect(loadAudioWaveform).toHaveBeenCalledWith(13, 12, expect.any(AbortSignal));
});

it("updates the cloud cursor from segment status even before the job summary catches up", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(audioWaveformKey(13, 4), {
    durationMs: 20_000,
    bucketMs: 5_000,
    peaks: Uint8Array.of(50, 10, 80, 0),
  });
  const job: AudioJob = {
    id: 4,
    source_id: 12,
    state: "completed",
    output_folder_id: 9,
    error_code: null,
    generated_count: 2,
    transcribed_count: 0,
    analysis_running: false,
    processing_options: { transcription: "cloud", gemini: false },
  };
  const analysis = {
    ...succeeded,
    transcription_method: "cloud",
    summary_state: "idle",
    corrected_transcription: null,
  } as const;
  const response: Awaited<ReturnType<typeof fetchDriveAudioAnalyses>> = {
    data: [
      {
        id: 1,
        drive_item_id: 30,
        name: "1",
        start_ms: 500,
        end_ms: 2500,
        analysis: null,
      },
      {
        id: 2,
        drive_item_id: 31,
        name: "2",
        start_ms: 5000,
        end_ms: 8500,
        analysis: { ...analysis, transcription_state: "running", transcription: null },
      },
    ],
    available: { browser_transcription: false, transcription: true, summary: false },
    usage: { daily: usage, monthly: usage },
  };
  vi.mocked(fetchDriveAudioAnalyses).mockResolvedValue(response);
  render(
    <QueryClientProvider client={client}>
      <AudioTranscriptionTimeline organizationId={13} job={job} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("0:05.0 – 0:08.5")).toBeVisible();
  expect(screen.getByText("0 / 2 区間完了")).toBeVisible();
  expect(screen.getByText("0:20")).toBeInTheDocument();
  vi.mocked(fetchDriveAudioAnalyses).mockResolvedValue({
    ...response,
    data: response.data.map((segment) =>
      segment.id === 2 ? { ...segment, analysis } : segment,
    ),
  });
  expect(
    await screen.findByText("1 / 2 区間完了", {}, { timeout: 3500 }),
  ).toBeVisible();
  expect(screen.getByText("0:08.5", { selector: "time" })).toBeVisible();
  expect(screen.queryByText("現在処理中")).toBeNull();
});
