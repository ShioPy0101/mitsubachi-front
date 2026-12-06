import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AudioAnalysisDetails } from "./AudioAnalysisDetails";
import { fetchDriveAudioDetails } from "./driveAudioAnalysisApi";

vi.mock("./driveAudioAnalysisApi", () => ({ fetchDriveAudioDetails: vi.fn() }));

it("shows the corrected text and title without displaying the original or provider names", async () => {
  vi.mocked(fetchDriveAudioDetails).mockResolvedValue({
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
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AudioAnalysisDetails organizationId={13} itemId={24} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText("東京です。")).toBeInTheDocument();
  expect(screen.getByText("東京の案内")).toBeInTheDocument();
  expect(screen.queryByText("東経です")).not.toBeInTheDocument();
  expect(screen.queryByText("Gemini")).not.toBeInTheDocument();
  expect(fetchDriveAudioDetails).toHaveBeenCalledWith(13, 24);
});
