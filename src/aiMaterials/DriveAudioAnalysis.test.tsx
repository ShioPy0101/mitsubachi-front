import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { DriveAudioAnalysis } from "./DriveAudioAnalysis";
import {
  fetchDriveAudioAnalyses,
  requestDriveAudioAnalysis,
} from "./driveAudioAnalysisApi";

vi.mock("./driveAudioAnalysisApi", () => ({
  fetchDriveAudioAnalyses: vi.fn(),
  requestDriveAudioAnalysis: vi.fn(),
}));

it("uses the selected Drive segment and shows the persisted transcript and summary", async () => {
  type Reply = Awaited<ReturnType<typeof fetchDriveAudioAnalyses>>;
  const window = {
    membership_audio_ms: 0,
    organization_audio_ms: 0,
    membership: {},
    organization: {},
  };
  const reply: Reply = {
    data: [
      {
        id: 41,
        drive_item_id: 53,
        name: "segment_001",
        start_ms: 100,
        end_ms: 3000,
        analysis: null,
      },
    ],
    available: { browser_transcription: false, transcription: true, summary: true },
    usage: { daily: window, monthly: window },
  };

  vi.mocked(fetchDriveAudioAnalyses).mockImplementation(() =>
    Promise.resolve(structuredClone(reply)),
  );
  vi.mocked(requestDriveAudioAnalysis).mockImplementation((_, __, body) => {
    const saved = {
      transcription_state: "succeeded" as const,
      transcription_method: "cloud",
      transcription_model: "mock",
      transcription: "Platform one.",
      error_code: null,
      summary_state:
        body.operation === "summary" ? ("succeeded" as const) : ("idle" as const),
      summary_model: body.operation === "summary" ? "mock" : null,
      summary:
        body.operation === "summary"
          ? {
              summary: "1番線の案内",
              keywords: ["番線"],
              entities: [],
              category: "鉄道",
            }
          : null,
    };
    reply.data[0].analysis = saved;
    return Promise.resolve(saved);
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DriveAudioAnalysis organizationId={2} jobId={7} />
    </QueryClientProvider>,
  );

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "文字起こし・要約" }));
  await user.click(await screen.findByRole("button", { name: "文字起こしを実行" }));
  expect(await screen.findByText("Platform one.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Geminiで命名・要約" }));
  expect(await screen.findByText("1番線の案内")).toBeInTheDocument();
  expect(requestDriveAudioAnalysis).toHaveBeenNthCalledWith(1, 2, 7, {
    operation: "transcription",
    segment_id: 41,
  });
  expect(requestDriveAudioAnalysis).toHaveBeenNthCalledWith(2, 2, 7, {
    operation: "summary",
    segment_id: 41,
  });
});
