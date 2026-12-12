import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { apiRequest } from "../../api/client";
import { AudioSplitOrganizationSettings } from "./AudioSplitOrganizationSettings";

vi.mock("../../api/client");

it("updates the organization named in the management URL", async () => {
  const initial = {
    enabled: false,
    detection: "silence",
    bitrate_kbps: 96,
    minimum_silence_ms: 500,
    noise_db: -35,
    padding_ms: 150,
  };
  const path = "/api/v1/system_admin/organizations/42/ai_audio_settings";
  vi.mocked(apiRequest)
    .mockResolvedValueOnce({ data: { processing_options: initial } })
    .mockResolvedValueOnce({
      data: { processing_options: { ...initial, enabled: true } },
    });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <AudioSplitOrganizationSettings organizationId={42} />
    </QueryClientProvider>,
  );
  const enabled = await screen.findByRole("checkbox", {
    name: "音声分割を利用可能にする",
  });
  fireEvent.click(enabled);
  fireEvent.click(screen.getByRole("button", { name: "音声分割設定を保存" }));

  expect(await screen.findByRole("status")).toHaveTextContent(
    "音声分割設定を保存しました。",
  );
  expect(apiRequest).toHaveBeenNthCalledWith(1, path);
  expect(apiRequest).toHaveBeenNthCalledWith(2, path, {
    method: "PATCH",
    body: { processing_options: { ...initial, enabled: true } },
  });
});
