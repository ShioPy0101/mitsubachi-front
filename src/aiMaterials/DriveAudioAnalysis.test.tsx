import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { ApiError } from "../api/errors";
import { DriveAudioAnalysis } from "./DriveAudioAnalysis";
import {
  fetchDriveAudioAnalyses,
  requestDriveAudioAnalysis,
} from "./driveAudioAnalysisApi";

vi.mock("./driveAudioAnalysisApi", () => ({
  fetchDriveAudioAnalyses: vi.fn(),
  requestDriveAudioAnalysis: vi.fn(),
}));

const usageWindow = {
  membership_audio_ms: 0,
  organization_audio_ms: 0,
  membership: {},
  organization: {},
};

it("shows an organization access message when the analysis API returns not found", async () => {
  vi.mocked(fetchDriveAudioAnalyses).mockRejectedValue(
    new ApiError(404, "Couldn't find OrganizationMembership"),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DriveAudioAnalysis organizationId={2} jobId={7} />
    </QueryClientProvider>,
  );

  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "文字起こし・要約" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("選択中の組織を確認");
  expect(screen.queryByText(/OrganizationMembership/)).not.toBeInTheDocument();
});

it("requests Agent correction with transcription and displays the corrected text above the raw text", async () => {
  type Reply = Awaited<ReturnType<typeof fetchDriveAudioAnalyses>>;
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
    usage: { daily: usageWindow, monthly: usageWindow },
  };

  vi.mocked(fetchDriveAudioAnalyses).mockImplementation(() =>
    Promise.resolve(structuredClone(reply)),
  );
  vi.mocked(requestDriveAudioAnalysis).mockImplementation((_, __, body) => {
    const saved = {
      transcription_state: "succeeded" as const,
      transcription_method: "cloud",
      transcription_model: "mock",
      transcription: "東経行き、1番線です。",
      corrected_transcription: "東京行きの列車は1番線です。",
      error_code: null,
      summary_state: "succeeded" as const,
      summary_model: "mock",
      summary: {
        summary: "1番線の案内",
        keywords: ["番線"],
        entities: ["東京"],
        category: "鉄道",
        correction_status: "applied" as const,
      },
    };
    expect(body.correct_transcription).toBe(true);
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
  await user.click(
    await screen.findByRole("button", { name: "文字起こし・鉄道補正を実行" }),
  );
  expect(await screen.findByText("東京行きの列車は1番線です。")).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "文字起こし（Gemini補正後）" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Whisperの原文").closest("details")).toHaveTextContent(
    "東経行き、1番線です。",
  );
  expect(await screen.findByText("1番線の案内")).toBeInTheDocument();
  expect(requestDriveAudioAnalysis).toHaveBeenNthCalledWith(1, 2, 7, {
    operation: "transcription",
    segment_id: 41,
    correct_transcription: true,
  });
  expect(requestDriveAudioAnalysis).toHaveBeenCalledTimes(1);
});

it.each([
  ["non_transit", "鉄道放送と判定されなかったため、補正後の本文はありません。"],
  ["not_applied", "鉄道補正を適用できませんでした。"],
] as const)(
  "keeps the original transcript collapsed when correction is %s",
  async (correctionStatus, message) => {
    const original = "補正前のWhisper出力";
    vi.mocked(fetchDriveAudioAnalyses).mockResolvedValue({
      data: [
        {
          id: 41,
          drive_item_id: 53,
          name: "segment_001.mp3",
          start_ms: 0,
          end_ms: 3000,
          analysis: {
            transcription_state: "succeeded",
            transcription_method: "browser",
            transcription_model: "Whisper",
            transcription: original,
            corrected_transcription: null,
            error_code: null,
            summary_state: "succeeded",
            summary_model: "Gemini",
            summary: {
              summary: "生成された要約",
              category: "放送",
              keywords: [],
              entities: [],
              correction_status: correctionStatus,
            },
          },
        },
      ],
      available: { browser_transcription: true, transcription: true, summary: true },
      usage: { daily: usageWindow, monthly: usageWindow },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <DriveAudioAnalysis organizationId={2} jobId={7} />
      </QueryClientProvider>,
    );
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "文字起こし・要約" }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "文字起こし（Gemini補正後）" }),
    ).toBeInTheDocument();
    const originalDetails = screen
      .getByText(original, { exact: true })
      .closest("details");
    expect(originalDetails).toContainElement(screen.getByText("Whisperの原文"));
    expect(originalDetails).not.toHaveAttribute("open");
  },
);

it("offers a retry for an invalid saved browser transcript without offering Gemini", async () => {
  vi.mocked(requestDriveAudioAnalysis).mockClear();
  vi.mocked(fetchDriveAudioAnalyses).mockResolvedValue({
    data: [
      {
        id: 41,
        drive_item_id: 53,
        name: "segment_001.mp3",
        start_ms: 0,
        end_ms: 3000,
        analysis: {
          transcription_state: "succeeded",
          transcription_method: "browser",
          transcription_model: "mock",
          transcription_invalid: true,
          transcription: null,
          summary_state: "idle",
          summary: null,
          summary_model: null,
          error_code: null,
        },
      },
    ],
    available: { browser_transcription: false, transcription: true, summary: true },
    usage: { daily: usageWindow, monthly: usageWindow },
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DriveAudioAnalysis organizationId={2} jobId={7} />
    </QueryClientProvider>,
  );

  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "文字起こし・要約" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "以前の端末文字起こしに異常",
  );
  expect(screen.getByRole("button", { name: "文字起こしを再試行" })).toBeEnabled();
  expect(
    screen.queryByRole("button", { name: "鉄道補正・命名・要約を実行" }),
  ).not.toBeInTheDocument();
  expect(requestDriveAudioAnalysis).not.toHaveBeenCalled();
});
