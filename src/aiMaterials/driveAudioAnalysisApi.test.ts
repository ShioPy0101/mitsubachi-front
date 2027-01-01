import { expect, it, vi } from "vitest";
import { apiRequest } from "../api/client";
import { fetchDriveAudioDetails } from "./driveAudioAnalysisApi";

vi.mock("../api/client", () => ({ apiRequest: vi.fn() }));

it("題名と要約だけの解析結果を読める", async () => {
  const summary = { filename_title: "東京の案内", summary: "駅の案内" };
  vi.mocked(apiRequest).mockResolvedValue({
    data: {
      transcription_state: "succeeded",
      summary_state: "succeeded",
      transcription_method: "browser",
      transcription_model: "Whisper",
      transcription: "東京です。",
      summary,
      summary_model: "Gemini",
      error_code: null,
    },
  });

  expect((await fetchDriveAudioDetails(13, 24))?.summary).toEqual(summary);
});
