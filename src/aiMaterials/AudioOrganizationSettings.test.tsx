import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import { AudioOrganizationSettings } from "./AudioOrganizationSettings";

vi.mock("../api/client");

it("updates the organization named in the management URL", async () => {
  const initial = {
    enabled: false,
    detection: "silence",
    transcription: "cloud",
    gemini: true,
    bitrate_kbps: 96,
    minimum_silence_ms: 500,
    noise_db: -35,
    padding_ms: 150,
  };
  const path = "/api/v1/system_admin/organizations/42/ai_audio_settings";
  const limits = {
    cloud_audio_daily_ms: 1500,
    cloud_audio_monthly_ms: 9000,
    summary_daily_requests: 3,
    summary_monthly_requests: 10,
  };
  const config = {
    analysis_paused: false,
    audio_only_uploads: false,
    processing_options: initial,
    models: { browser: "whisper", cloud: "workers-ai" },
    limits,
    maximums: limits,
  };
  vi.mocked(apiRequest)
    .mockResolvedValueOnce({ data: config })
    .mockResolvedValueOnce({
      data: { ...config, processing_options: { ...initial, enabled: true } },
    });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <AudioOrganizationSettings organizationId={42} />
    </QueryClientProvider>,
  );
  const enabled = await screen.findByRole("checkbox", {
    name: "AI素材整理を有効にする",
  });
  fireEvent.click(enabled);
  fireEvent.click(screen.getByRole("button", { name: "処理設定を保存" }));

  expect(await screen.findByRole("status")).toHaveTextContent(
    "処理設定を保存しました。",
  );
  expect(apiRequest).toHaveBeenNthCalledWith(1, path);
  expect(apiRequest).toHaveBeenNthCalledWith(2, path, {
    method: "PATCH",
    body: {
      analysis_paused: false,
      audio_only_uploads: false,
      processing_options: { ...initial, enabled: true },
      limits,
    },
  });
});
