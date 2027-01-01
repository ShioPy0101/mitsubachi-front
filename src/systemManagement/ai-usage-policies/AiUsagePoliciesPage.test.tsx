import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { apiRequest } from "../../api/client";
import { defaultAudioSplitSettings } from "./api";
import { AiUsagePoliciesPage } from "./AiUsagePoliciesPage";

vi.mock("../../api/client");

const noLimits = {
  cloud_audio_daily_ms: null,
  cloud_audio_monthly_ms: null,
  summary_daily_requests: null,
  summary_monthly_requests: null,
};
const browser = {
  id: 1,
  name: "ブラウザ",
  ai_enabled: true,
  transcription_method: "browser",
  cloud_correction: true,
  proper_noun_correction: false,
  usage_limits_enabled: false,
  limits: noLimits,
  audio_split_settings: defaultAudioSplitSettings,
  default_policy: true,
  lock_version: 0,
  organization_count: 1,
};
const whisper = {
  ...browser,
  id: 2,
  name: "Whisper",
  transcription_method: "whisper",
  default_policy: false,
  lock_version: 3,
  organization_count: 1,
};
const unused = {
  ...browser,
  id: 3,
  name: "Gemini",
  transcription_method: "gemini",
  default_policy: false,
  organization_count: 0,
};
const list = {
  data: [browser, whisper, unused],
  organizations: [
    { id: 10, name: "東京支社", ai_usage_policy_id: 1 },
    { id: 11, name: "大阪支社", ai_usage_policy_id: 2 },
  ],
  maximums: {
    cloud_audio_daily_ms: 2 ** 53 - 1,
    cloud_audio_monthly_ms: 2 ** 53 - 1,
    summary_daily_requests: 2 ** 31 - 1,
    summary_monthly_requests: 2 ** 31 - 1,
  },
};
const path = "/api/v1/system_admin/ai_usage_policies";
const settingsPath = "/api/v1/system_admin/ai_system_settings";
const settings = {
  data: {
    max_source_bytes: 150 * 1024 * 1024,
    lock_version: 2,
    max_sources: 20,
    max_source_duration_ms: 6 * 60 * 60 * 1000,
    max_segments: 1000,
    compression_enabled: true,
    compression_threshold_db: 18,
    audio_speed: 1.0,
    maximum_pause_ms: 1000,
  },
  ranges: {
    max_source_bytes: { minimum: 1024 * 1024, maximum: 500 * 1024 * 1024 },
    max_sources: { minimum: 1, maximum: 2 ** 31 - 1 },
    max_source_duration_ms: { minimum: 3600000, maximum: 43200000 },
    max_segments: { minimum: 1, maximum: 1000 },
    compression_threshold_db: { minimum: 0, maximum: 80 },
    audio_speed: { minimum: 1, maximum: 2 },
    maximum_pause_ms: { minimum: 250, maximum: 1000 },
  },
};

beforeEach(() => {
  vi.mocked(apiRequest).mockReset();
  vi.mocked(apiRequest).mockImplementation((url: string, init?: { method?: string }) =>
    Promise.resolve(
      (init?.method ?? "GET") !== "GET"
        ? { data: {} }
        : url === path
          ? list
          : url === settingsPath
            ? settings
            : { data: {} },
    ),
  );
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

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AiUsagePoliciesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function policyRow(name: string) {
  const table = screen.getAllByRole("table")[0];
  return within(table)
    .getByRole("rowheader", { name: new RegExp(name) })
    .closest("tr")!;
}

it("lists policies with organization counts and guards deletion", async () => {
  renderPage();
  await screen.findByRole("rowheader", { name: /標準（新しい組織に適用）/ });

  expect(
    within(policyRow("ブラウザ")).getByRole("button", { name: "1 組織" }),
  ).toBeInTheDocument();
  expect(
    within(policyRow("ブラウザ")).getByRole("button", { name: "削除" }),
  ).toBeDisabled();
  expect(
    within(policyRow("Whisper")).getByRole("button", { name: "削除" }),
  ).toBeDisabled();
  expect(
    within(policyRow("Gemini")).getByRole("button", { name: "削除" }),
  ).toBeEnabled();
  expect(
    within(policyRow("Whisper")).getByText(
      /文字起こし: Whisper（Workers AI） \/ クラウド補正あり \/ 無制限/,
    ),
  ).toBeInTheDocument();
});

it("creates a policy with limits that stay saved", async () => {
  renderPage();
  fireEvent.click(await screen.findByRole("button", { name: "ポリシーを追加" }));
  const dialog = await screen.findByRole("dialog", { name: "ポリシーを追加" });
  fireEvent.change(within(dialog).getByRole("textbox", { name: "名前" }), {
    target: { value: "Whisper（上限あり）" },
  });
  fireEvent.change(within(dialog).getByRole("combobox", { name: "文字起こし方式" }), {
    target: { value: "whisper" },
  });
  fireEvent.change(within(dialog).getByRole("combobox", { name: "区間の検出方式" }), {
    target: { value: "browser_vad" },
  });
  fireEvent.change(
    within(dialog).getByRole("combobox", { name: "MP3ビットレート（kbps）" }),
    {
      target: { value: "128" },
    },
  );
  expect(
    within(dialog).getByRole("spinbutton", { name: "無音閾値（dB）" }),
  ).toBeDisabled();
  fireEvent.click(
    within(dialog).getByRole("checkbox", { name: "利用量制限を有効にする" }),
  );
  fireEvent.change(
    within(dialog).getByRole("spinbutton", { name: "クラウド文字起こし 日次（秒）" }),
    {
      target: { value: "3600" },
    },
  );
  fireEvent.change(
    within(dialog).getByRole("spinbutton", {
      name: "クラウド補正・要約 日次（素材数）",
    }),
    {
      target: { value: "50" },
    },
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "ポリシーを追加" }));

  await vi.waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(path, {
      method: "POST",
      body: {
        name: "Whisper（上限あり）",
        ai_enabled: true,
        transcription_method: "whisper",
        cloud_correction: true,
        proper_noun_correction: false,
        usage_limits_enabled: true,
        audio_split_settings: {
          ...defaultAudioSplitSettings,
          detection: "browser_vad",
          bitrate_kbps: 128,
        },
        limits: {
          ...noLimits,
          cloud_audio_daily_ms: 3_600_000,
          summary_daily_requests: 50,
        },
      },
    }),
  );
});

it("asks before an edit that changes organizations and sends the lock version", async () => {
  renderPage();
  await screen.findByRole("rowheader", { name: /Whisper/ });
  fireEvent.click(within(policyRow("Whisper")).getByRole("button", { name: "編集" }));
  const dialog = await screen.findByRole("dialog", { name: "ポリシーを編集" });
  fireEvent.click(
    within(dialog).getByRole("checkbox", { name: "AI素材整理を許可する" }),
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "ポリシーを保存" }));

  const confirm = await screen.findByRole("dialog", { name: "ポリシーの変更" });
  expect(confirm).toHaveTextContent("所属する 1 組織にすぐ反映されます");
  fireEvent.click(within(confirm).getByRole("button", { name: "保存" }));
  await vi.waitFor(() =>
    expect(vi.mocked(apiRequest).mock.calls).toContainEqual([
      `${path}/2`,
      {
        method: "PATCH",
        body: {
          name: "Whisper",
          ai_enabled: false,
          transcription_method: "whisper",
          cloud_correction: true,
          proper_noun_correction: false,
          usage_limits_enabled: false,
          audio_split_settings: defaultAudioSplitSettings,
          limits: noLimits,
          lock_version: 3,
        },
      },
    ]),
  );
});

it("searches organizations and moves the selected ones together", async () => {
  renderPage();
  const search = await screen.findByRole("searchbox", { name: "組織名・ID" });
  fireEvent.change(search, { target: { value: "11" } });
  expect(screen.queryByRole("link", { name: "東京支社" })).toBeNull();
  expect(screen.getByRole("link", { name: "大阪支社" })).toBeInTheDocument();
  fireEvent.change(search, { target: { value: "" } });

  fireEvent.click(screen.getByRole("checkbox", { name: "表示中の組織をすべて選択" }));
  fireEvent.change(screen.getByRole("combobox", { name: "選択した 2 組織の移動先" }), {
    target: { value: "3" },
  });
  fireEvent.click(screen.getByRole("button", { name: "選択した組織を移す" }));
  const confirm = await screen.findByRole("dialog", { name: "AI利用ポリシーの変更" });
  expect(confirm).toHaveTextContent(
    "2 組織を「Gemini」に移しますか？文字起こし方式または利用許可が変わります。",
  );
  fireEvent.click(within(confirm).getByRole("button", { name: "移す" }));

  await vi.waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(`${path}/assignments`, {
      method: "PATCH",
      body: { organization_ids: [10, 11], ai_usage_policy_id: 3 },
    }),
  );
});

it("filters organizations by a policy from its organization count", async () => {
  renderPage();
  await screen.findByRole("rowheader", { name: /Whisper/ });
  fireEvent.click(within(policyRow("Whisper")).getByRole("button", { name: "1 組織" }));

  expect(screen.getByRole("combobox", { name: "ポリシー" })).toHaveValue("2");
  expect(screen.queryByRole("link", { name: "東京支社" })).toBeNull();
  expect(screen.getByRole("link", { name: "大阪支社" })).toBeInTheDocument();
});

it("saves all common audio limits for every organization", async () => {
  renderPage();
  const input = await screen.findByRole("spinbutton", {
    name: /元音声の最大サイズ/,
  });
  expect(input).toHaveValue(150);
  const sources = screen.getByRole("spinbutton", { name: /1回に選べる音声/ });
  const hours = screen.getByRole("spinbutton", { name: /元音声の最大の長さ/ });
  const segments = screen.getByRole("spinbutton", { name: /素材の上限/ });
  expect(sources).toHaveValue(20);
  expect(hours).toHaveValue(6);
  expect(segments).toHaveValue(1000);
  fireEvent.change(sources, { target: { value: "25" } });
  fireEvent.change(hours, { target: { value: "8" } });
  fireEvent.change(segments, { target: { value: "750" } });

  const compression = screen.getByRole("combobox", { name: "AI認識用音声圧縮" });
  const threshold = screen.getByRole("spinbutton", { name: /音声圧縮しきい値/ });
  expect(compression).toHaveValue("enabled");
  expect(threshold).toHaveValue(18);
  const speed = screen.getByRole("spinbutton", { name: /AI送信時の音声速度/ });
  expect(speed).toHaveValue(1);
  fireEvent.change(speed, { target: { value: "1.25" } });
  const pause = screen.getByRole("spinbutton", { name: /AI送信時の無音の上限/ });
  expect(pause).toHaveValue(1000);
  expect(pause).toHaveAttribute("min", "250");
  expect(pause).toHaveAttribute("max", "1000");
  fireEvent.change(pause, { target: { value: "600" } });
  fireEvent.change(compression, { target: { value: "disabled" } });
  fireEvent.change(threshold, { target: { value: "25" } });
  fireEvent.change(input, { target: { value: "200" } });
  fireEvent.click(screen.getByRole("button", { name: "共通設定を保存" }));
  await screen.findByText("保存しました。");
  expect(apiRequest).toHaveBeenCalledWith(settingsPath, {
    method: "PATCH",
    body: {
      max_source_bytes: 200 * 1024 * 1024,
      max_sources: 25,
      max_source_duration_ms: 8 * 3600000,
      max_segments: 750,
      compression_enabled: false,
      compression_threshold_db: 25,
      audio_speed: 1.25,
      maximum_pause_ms: 600,
      lock_version: 2,
    },
  });
});

it("keeps the common settings usable with a Rails that has no pause limit", async () => {
  const data = { ...settings.data, maximum_pause_ms: undefined };
  const ranges = { ...settings.ranges, maximum_pause_ms: undefined };
  const respond = vi.mocked(apiRequest).getMockImplementation()!;
  vi.mocked(apiRequest).mockImplementation((url, init) =>
    url === settingsPath && (init?.method ?? "GET") === "GET"
      ? Promise.resolve({ data, ranges })
      : respond(url, init),
  );
  renderPage();
  await screen.findByRole("spinbutton", { name: /AI送信時の音声速度/ });
  expect(
    screen.queryByRole("spinbutton", { name: /AI送信時の無音の上限/ }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "共通設定を保存" }));
  await screen.findByText("保存しました。");
  const saved = vi
    .mocked(apiRequest)
    .mock.calls.find(([url, init]) => url === settingsPath && init?.method === "PATCH");
  expect(saved?.[1]?.body).not.toHaveProperty("maximum_pause_ms");
});

it("turns proper noun correction on only together with cloud correction", async () => {
  renderPage();
  await screen.findByRole("rowheader", { name: /Gemini/ });
  fireEvent.click(within(policyRow("Gemini")).getByRole("button", { name: "編集" }));
  const dialog = await screen.findByRole("dialog", { name: "ポリシーを編集" });
  const correction = within(dialog).getByRole("checkbox", {
    name: /クラウドで文字起こしを補正/,
  });
  const properNouns = within(dialog).getByRole("checkbox", { name: /固有名詞補正/ });
  expect(properNouns).not.toBeChecked();
  fireEvent.click(properNouns);
  expect(properNouns).toBeChecked();
  fireEvent.click(correction);
  expect(properNouns).toBeDisabled();
  expect(properNouns).not.toBeChecked();
  fireEvent.click(correction);
  fireEvent.click(within(dialog).getByRole("button", { name: "ポリシーを保存" }));
  await vi.waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(`${path}/3`, {
      method: "PATCH",
      body: expect.objectContaining({
        cloud_correction: true,
        proper_noun_correction: true,
      }) as unknown,
    }),
  );
});

it("turns automatic tagging on only together with proper noun correction", async () => {
  vi.mocked(apiRequest).mockResolvedValue({
    ...list,
    data: list.data.map((policy) => ({ ...policy, auto_tagging: false })),
  });
  renderPage();
  await screen.findByRole("rowheader", { name: /Gemini/ });
  fireEvent.click(within(policyRow("Gemini")).getByRole("button", { name: "編集" }));
  const dialog = await screen.findByRole("dialog", { name: "ポリシーを編集" });
  const properNouns = within(dialog).getByRole("checkbox", { name: /固有名詞補正）/ });
  const tagging = within(dialog).getByRole("checkbox", { name: /自動タグ付与/ });
  expect(tagging).toBeDisabled();
  expect(dialog).toHaveTextContent("駅名の補正が不要な録音や駅名のない録音でも");
  fireEvent.click(properNouns);
  fireEvent.click(tagging);
  expect(tagging).toBeChecked();
  fireEvent.click(properNouns);
  expect(tagging).toBeDisabled();
  expect(tagging).not.toBeChecked();
  fireEvent.click(properNouns);
  fireEvent.click(within(dialog).getByRole("button", { name: "ポリシーを保存" }));
  await vi.waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(`${path}/3`, {
      method: "PATCH",
      body: expect.objectContaining({
        proper_noun_correction: true,
        auto_tagging: true,
      }) as unknown,
    }),
  );
});

const batchSettings = {
  max_sources: 20,
  request_max_audio_ms: 3_599_000,
  request_max_recordings: 20,
  preparation_timeout_ms: 3_600_000,
};
const batchList = {
  ...list,
  data: [
    {
      ...unused,
      drive_processing_enabled: true,
      batch_processing_enabled: false,
      batch_settings: batchSettings,
      limits: { ...noLimits, batch_daily_submission_limit: null },
    },
  ],
  batch_setting_defaults: batchSettings,
  batch_setting_ranges: {
    max_sources: { minimum: 1, maximum: 2 ** 31 - 1 },
    request_max_audio_ms: { minimum: 60_000, maximum: 3_599_000 },
    request_max_recordings: { minimum: 1, maximum: 100 },
    preparation_timeout_ms: { minimum: 60_000, maximum: 86_400_000 },
  },
};

it("allows both entry points at once and sends batch limits in the server's units", async () => {
  vi.mocked(apiRequest).mockImplementation((url) =>
    Promise.resolve(
      url === path ? batchList : url === settingsPath ? settings : { data: {} },
    ),
  );
  renderPage();
  await screen.findByRole("rowheader", { name: /Gemini/ });
  fireEvent.click(within(policyRow("Gemini")).getByRole("button", { name: "編集" }));
  const dialog = await screen.findByRole("dialog", { name: "ポリシーを編集" });
  const batch = within(dialog).getByRole("checkbox", { name: /一括処理型/ });
  expect(
    within(dialog).getByRole("checkbox", { name: /ドライブ統合型/ }),
  ).toBeChecked();
  expect(batch).not.toBeChecked();
  const wait = within(dialog).getByRole("spinbutton", {
    name: "進展のない素材を待つ時間（分）",
  });
  expect(wait).toBeDisabled();
  fireEvent.click(batch);
  expect(wait).toHaveValue(60);
  fireEvent.change(wait, { target: { value: "30" } });
  fireEvent.click(
    within(dialog).getByRole("checkbox", { name: "利用量制限を有効にする" }),
  );
  fireEvent.change(
    within(dialog).getByRole("spinbutton", { name: "一括処理の実行回数 日次（回）" }),
    { target: { value: "0" } },
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "ポリシーを保存" }));

  await vi.waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(
      `${path}/3`,
      expect.objectContaining({ method: "PATCH" }),
    ),
  );
  const call = vi.mocked(apiRequest).mock.calls.find(([url]) => url === `${path}/3`);
  expect(call?.[1]?.body).toMatchObject({
    drive_processing_enabled: true,
    batch_processing_enabled: true,
    batch_settings: { ...batchSettings, preparation_timeout_ms: 1_800_000 },
    limits: { batch_daily_submission_limit: 0 },
  });
});

it("does not offer or send batch settings to a server without them", async () => {
  renderPage();
  await screen.findByRole("rowheader", { name: /Gemini/ });
  fireEvent.click(within(policyRow("Gemini")).getByRole("button", { name: "編集" }));
  const dialog = await screen.findByRole("dialog", { name: "ポリシーを編集" });
  expect(within(dialog).queryByRole("checkbox", { name: /一括処理型/ })).toBeNull();
  expect(within(dialog).queryByRole("spinbutton", { name: /実行回数/ })).toBeNull();
});

it.each([
  { saved: null, unlimited: true, input: "15", sent: 15_000_000_000 },
  { saved: 0, unlimited: false, input: null, sent: 0 },
  { saved: 15_000_000_000, unlimited: false, input: null, sent: 15_000_000_000 },
])(
  "edits the storage limit in GB independently of AI (saved: $saved)",
  async ({ saved, unlimited, input, sent }) => {
    vi.mocked(apiRequest).mockImplementation((url) =>
      Promise.resolve(
        url === path
          ? {
              ...list,
              data: [{ ...unused, ai_enabled: false, storage_limit_bytes: saved }],
              maximums: { ...list.maximums, storage_limit_bytes: 2 ** 53 - 1 },
            }
          : url === settingsPath
            ? settings
            : { data: {} },
      ),
    );
    renderPage();
    await screen.findByRole("rowheader", { name: /Gemini/ });
    fireEvent.click(within(policyRow("Gemini")).getByRole("button", { name: "編集" }));
    const dialog = await screen.findByRole("dialog", { name: "ポリシーを編集" });
    const toggle = within(dialog).getByRole("checkbox", {
      name: "保存容量を無制限にする",
    });
    const field = within(dialog).getByRole("spinbutton", {
      name: "保存容量の上限（GB）",
    });
    expect(toggle).toHaveProperty("checked", unlimited);
    expect(field).toHaveProperty("disabled", unlimited);
    if (input) {
      fireEvent.click(toggle);
      fireEvent.change(field, { target: { value: input } });
    }
    fireEvent.click(within(dialog).getByRole("button", { name: "ポリシーを保存" }));
    await vi.waitFor(() => {
      const call = vi
        .mocked(apiRequest)
        .mock.calls.find(([url]) => url === `${path}/3`);
      expect(call?.[1]?.body).toMatchObject({ storage_limit_bytes: sent });
    });
  },
);

it("edits the forced MP3 conversion policy independently of AI", async () => {
  vi.mocked(apiRequest).mockImplementation((url, init) =>
    Promise.resolve(
      init?.method === "PATCH"
        ? { data: {} }
        : url === path
          ? {
              ...list,
              data: [{ ...unused, ai_enabled: false, force_mp3_uploads: false }],
            }
          : settings,
    ),
  );
  renderPage();
  await screen.findByRole("rowheader", { name: "Gemini" });
  fireEvent.click(within(policyRow("Gemini")).getByRole("button", { name: "編集" }));
  const dialog = await screen.findByRole("dialog", { name: "ポリシーを編集" });
  fireEvent.click(
    within(dialog).getByRole("checkbox", { name: "WAVのMP3変換を強制する" }),
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "ポリシーを保存" }));
  await vi.waitFor(() =>
    expect(
      vi
        .mocked(apiRequest)
        .mock.calls.find(
          ([url, init]) => url === `${path}/3` && init?.method === "PATCH",
        )?.[1]?.body,
    ).toMatchObject({ force_mp3_uploads: true, ai_enabled: false }),
  );
});
