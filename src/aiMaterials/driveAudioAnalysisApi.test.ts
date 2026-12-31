import { expect, it, vi } from "vitest";
import { apiRequest } from "../api/client";
import { fetchDriveAudioDetails } from "./driveAudioAnalysisApi";

vi.mock("../api/client", () => ({ apiRequest: vi.fn() }));

const result = (summary: object) => ({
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

// 廃止した項目は、過去の解析結果には残り、新しい解析結果には含まれない。
it.each([
  ["過去", { category: "鉄道", keywords: ["東京"], entities: ["東京"] }],
  ["新しい", {}],
])("%s解析結果を読める", async (_, dropped) => {
  vi.mocked(apiRequest).mockResolvedValue(
    result({ filename_title: "東京の案内", summary: "駅の案内", ...dropped }),
  );

  const details = await fetchDriveAudioDetails(13, 24);

  expect(details?.summary).toEqual({
    filename_title: "東京の案内",
    summary: "駅の案内",
  });
});
