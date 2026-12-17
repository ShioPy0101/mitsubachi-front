import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import { AudioOrganizationSettings } from "./AudioOrganizationSettings";

vi.mock("../api/client");

const limits = {
  cloud_audio_daily_ms: null,
  cloud_audio_monthly_ms: null,
  summary_daily_requests: 20,
  summary_monthly_requests: null,
};
const whisper = {
  id: 2,
  name: "Whisper",
  ai_enabled: true,
  transcription_method: "whisper",
  cloud_correction: true,
  usage_limits_enabled: true,
  limits,
  default_policy: false,
  lock_version: 0,
};
const disabled = {
  ...whisper,
  id: 4,
  name: "使用不可",
  ai_enabled: false,
  transcription_method: "none",
  cloud_correction: false,
  usage_limits_enabled: false,
};
const options = {
  detection: "silence",
  transcription: "cloud",
  gemini: true,
  bitrate_kbps: 96,
  minimum_silence_ms: 500,
  noise_db: -35,
  padding_ms: 150,
};
const settingsPath = "/api/v1/system_admin/organizations/42/ai_audio_settings";
const policiesPath = "/api/v1/system_admin/ai_usage_policies";

function setup(responses: Record<string, unknown[]>) {
  vi.mocked(apiRequest).mockImplementation(
    (path: string, init?: { method?: string }) => {
      const queue = responses[`${init?.method ?? "GET"} ${path}`];
      if (!queue?.length)
        return Promise.reject(new Error(`unexpected ${init?.method ?? "GET"} ${path}`));
      return Promise.resolve(queue.length > 1 ? queue.shift() : queue[0]);
    },
  );
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AudioOrganizationSettings organizationId={42} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  vi.mocked(apiRequest).mockReset();
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal(
    this: HTMLDialogElement,
  ) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  });
});

it("shows the applied policy and its effective settings", async () => {
  setup({
    [`GET ${settingsPath}`]: [
      { data: { ai_usage_policy: whisper, processing_options: options } },
    ],
    [`GET ${policiesPath}`]: [
      { data: [whisper, disabled], organizations: [], maximums: {} },
    ],
  });

  expect(await screen.findByRole("link", { name: "Whisper" })).toHaveAttribute(
    "href",
    "/system-admin/ai-usage-policies",
  );
  expect(screen.getByText("Whisper（Workers AI）")).toBeInTheDocument();
  expect(screen.getByText(/クラウド補正・要約 日次（素材数）: 20/)).toBeInTheDocument();
  expect(
    screen.queryByRole("checkbox", { name: "この組織でAI素材整理を許可する" }),
  ).toBeNull();
});

it("moves the organization to another policy after confirmation", async () => {
  const client = setup({
    [`GET ${settingsPath}`]: [
      { data: { ai_usage_policy: whisper, processing_options: options } },
    ],
    [`GET ${policiesPath}`]: [
      { data: [whisper, disabled], organizations: [], maximums: {} },
    ],
    [`PATCH ${policiesPath}/assignments`]: [{ data: [] }],
  });
  const preferences = ["organization-audio-preferences", 12, 42];
  client.setQueryData(preferences, { value: true });

  const select = await screen.findByRole("combobox", {
    name: "所属するAI利用ポリシー",
  });
  fireEvent.change(select, { target: { value: "4" } });
  const dialog = await screen.findByRole("dialog", { name: "AI利用ポリシーの変更" });
  fireEvent.click(within(dialog).getByRole("button", { name: "移す" }));

  await vi.waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(`${policiesPath}/assignments`, {
      method: "PATCH",
      body: { organization_ids: [42], ai_usage_policy_id: 4 },
    }),
  );
  await vi.waitFor(() =>
    expect(client.getQueryState(preferences)?.isInvalidated).toBe(true),
  );
});

it("saves only the audio splitting values", async () => {
  setup({
    [`GET ${settingsPath}`]: [
      { data: { ai_usage_policy: whisper, processing_options: options } },
    ],
    [`GET ${policiesPath}`]: [{ data: [whisper], organizations: [], maximums: {} }],
    [`PATCH ${settingsPath}`]: [
      {
        data: {
          ai_usage_policy: whisper,
          processing_options: { ...options, bitrate_kbps: 128 },
        },
      },
    ],
  });

  fireEvent.click(await screen.findByText("音声分割の調整（この組織だけ）"));
  fireEvent.change(screen.getByRole("combobox", { name: "MP3ビットレート（kbps）" }), {
    target: { value: "128" },
  });
  fireEvent.click(screen.getByRole("button", { name: "音声分割の設定を保存" }));

  expect(await screen.findByRole("status")).toHaveTextContent(
    "音声分割の設定を保存しました。",
  );
  expect(apiRequest).toHaveBeenCalledWith(settingsPath, {
    method: "PATCH",
    body: {
      processing_options: {
        detection: "silence",
        bitrate_kbps: 128,
        minimum_silence_ms: 500,
        noise_db: -35,
        padding_ms: 150,
      },
    },
  });
});

it("shows this period's usage against the policy limits, and usage alone when unlimited", async () => {
  const usage = {
    cloud_audio_daily_ms: 90_000,
    cloud_audio_monthly_ms: 600_000,
    summary_daily_requests: 3,
    summary_monthly_requests: 12,
  };
  setup({
    [`GET ${settingsPath}`]: [
      { data: { ai_usage_policy: whisper, processing_options: options, usage } },
    ],
    [`GET ${policiesPath}`]: [
      { data: [whisper, disabled], organizations: [], maximums: {} },
    ],
  });
  const row = await screen.findByText(/クラウド補正・要約 日次（素材数）: 3 \/ 20/);
  expect(row).toHaveTextContent("クラウド文字起こし 日次（秒）: 90");
  expect(row).toHaveTextContent("クラウド文字起こし 月次（秒）: 600、");
  expect(row).not.toHaveTextContent("90 /");
});

it("shows usage under an unlimited policy without limits", async () => {
  const unlimited = { ...whisper, usage_limits_enabled: false };
  setup({
    [`GET ${settingsPath}`]: [
      {
        data: {
          ai_usage_policy: unlimited,
          processing_options: options,
          usage: {
            cloud_audio_daily_ms: 0,
            cloud_audio_monthly_ms: 0,
            summary_daily_requests: 3,
            summary_monthly_requests: 3,
          },
        },
      },
    ],
    [`GET ${policiesPath}`]: [{ data: [unlimited], organizations: [], maximums: {} }],
  });
  const row = await screen.findByText(/クラウド補正・要約 日次（素材数）: 3、/);
  expect(row).not.toHaveTextContent("/");
});
