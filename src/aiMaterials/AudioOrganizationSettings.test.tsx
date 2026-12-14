import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import { AudioOrganizationSettings } from "./AudioOrganizationSettings";

vi.mock("../api/client");

it("updates the organization named in the management URL", async () => {
  const initial = {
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
    materials_allowed: false,
    cloud_transcription_provider: "whisper",
    processing_options: initial,
    models: { browser: "whisper", cloud: "workers-ai" },
    limits,
    maximums: limits,
  };
  vi.mocked(apiRequest)
    .mockResolvedValueOnce({ data: config })
    .mockResolvedValueOnce({
      data: {
        ...config,
        materials_allowed: true,
        cloud_transcription_provider: "gemini_transcribe",
      },
    });

  const client = new QueryClient();
  const editedOrgKey = ["organization-audio-preferences", 12, 42];
  const otherOrgKey = ["organization-audio-preferences", 12, 99];
  client.setQueryData(editedOrgKey, { value: true });
  client.setQueryData(otherOrgKey, { value: true });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AudioOrganizationSettings organizationId={42} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const enabled = await screen.findByRole("checkbox", {
    name: "この組織でAI素材整理を許可する",
  });
  const provider = screen.getByRole("combobox", {
    name: "クラウド文字起こしのプロバイダー",
  });
  expect(provider).toHaveValue("whisper");
  fireEvent.change(provider, { target: { value: "gemini_transcribe" } });
  fireEvent.click(enabled);
  fireEvent.click(screen.getByRole("button", { name: "AI素材整理の設定を保存" }));

  expect(await screen.findByRole("status")).toHaveTextContent(
    "AI素材整理の設定を保存しました。",
  );
  expect(client.getQueryState(editedOrgKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(otherOrgKey)?.isInvalidated).toBe(false);
  expect(apiRequest).toHaveBeenNthCalledWith(1, path);
  expect(apiRequest).toHaveBeenNthCalledWith(2, path, {
    method: "PATCH",
    body: {
      materials_allowed: true,
      cloud_transcription_provider: "gemini_transcribe",
      processing_options: initial,
      limits,
    },
  });
});
