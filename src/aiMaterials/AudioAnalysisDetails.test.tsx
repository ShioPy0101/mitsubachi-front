import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AudioAnalysisDetails } from "./AudioAnalysisDetails";
import { fetchDriveAudioDetails } from "./driveAudioAnalysisApi";

vi.mock("./driveAudioAnalysisApi", () => ({ fetchDriveAudioDetails: vi.fn() }));

const correctedResult: NonNullable<Awaited<ReturnType<typeof fetchDriveAudioDetails>>> =
  {
    transcription_method: "browser",
    transcription_state: "succeeded",
    transcription: "東経です",
    corrected_transcription: "東京です。",
    transcription_model: "Whisper",
    summary_state: "succeeded",
    summary_model: "Gemini",
    transcribed_at: "2026-12-06T06:00:00Z",
    summarized_at: "2026-12-06T06:00:01Z",
    summary: {
      filename_title: "東京の案内",
      summary: "駅の案内",
      category: "鉄道",
      keywords: [],
      entities: [],
    },
    error_code: null,
  };

function renderAnalysis(result: typeof correctedResult) {
  vi.mocked(fetchDriveAudioDetails).mockResolvedValue(result);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AudioAnalysisDetails organizationId={13} itemId={24} />
    </QueryClientProvider>,
  );
}

it("shows the corrected text and title without displaying the original or provider names", async () => {
  renderAnalysis(correctedResult);

  expect(await screen.findByText("東京です。")).toBeInTheDocument();
  expect(screen.getByText("東京の案内")).toBeInTheDocument();
  expect(screen.queryByText("東経です")).not.toBeInTheDocument();
  expect(screen.queryByText("Gemini")).not.toBeInTheDocument();
  expect(fetchDriveAudioDetails).toHaveBeenCalledWith(13, 24);
});

it("shows the final text when both corrections and an original transcript exist", async () => {
  renderAnalysis({ ...correctedResult, collection_transcription: "最終版です。" });

  expect(await screen.findByText("最終版です。")).toBeInTheDocument();
  expect(screen.queryByText("東京です。")).not.toBeInTheDocument();
  expect(screen.queryByText("東経です")).not.toBeInTheDocument();
});

it.each([
  ["idle", null],
  ["succeeded", "non_transit"],
  ["succeeded", "not_applied"],
] as const)(
  "shows a saved original with summary state %s and correction status %s",
  async (summaryState, correctionStatus) => {
    renderAnalysis({
      ...correctedResult,
      summary_state: summaryState,
      summary:
        correctionStatus && correctedResult.summary
          ? { ...correctedResult.summary, correction_status: correctionStatus }
          : null,
      corrected_transcription: null,
      collection_transcription: "  ",
    });

    expect(await screen.findByText("東経です")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "文字起こし（原文）" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("表示できる文字起こしはありません。"),
    ).not.toBeInTheDocument();
  },
);

it("keeps an invalid original transcript out of the file details", async () => {
  renderAnalysis({
    ...correctedResult,
    corrected_transcription: null,
    transcription_invalid: true,
  });

  expect(
    await screen.findByText("表示できる文字起こしはありません。"),
  ).toBeInTheDocument();
  expect(screen.queryByText("東経です")).not.toBeInTheDocument();
});

it("shows the current sentences with human edits instead of the AI's corrected text", async () => {
  renderAnalysis({
    ...correctedResult,
    collection_transcription: "次は心得です。終点です。",
    sentences: [
      {
        start_ms: 5_000,
        end_ms: 7_000,
        text: "次は新得です。",
        revision: 1,
        precise: true,
      },
      {
        start_ms: 65_000,
        end_ms: 66_000,
        text: "終点です。",
        revision: 0,
        precise: true,
      },
    ],
  });

  expect(await screen.findByText("次は新得です。")).toBeInTheDocument();
  expect(screen.getByText(/0:05\.0 – 0:07\.0.*編集済み/)).toBeInTheDocument();
  expect(screen.getByText("終点です。")).toBeInTheDocument();
  expect(screen.queryByText(/心得/)).not.toBeInTheDocument();
});
