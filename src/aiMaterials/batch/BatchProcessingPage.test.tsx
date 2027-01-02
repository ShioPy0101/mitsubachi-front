import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { StrictMode } from "react";
import {
  BrowserRouter,
  MemoryRouter,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiRequest } from "../../api/client";
import { ApiError } from "../../api/errors";
import type { DriveItem } from "../../api/schemas";
import { AuthContext, type AuthContextValue } from "../../auth/AuthContext";
import { ToastProvider } from "../../components/ToastProvider";
import { uploadFile } from "../../drive/api";
import { encodeUploadMp3 } from "../../drive/mp3Encoding";
import { batchHandoffState } from "./batchHandoff";
import { BatchProcessingPage } from "./BatchProcessingPage";

vi.mock("../../api/client");
vi.mock("../../drive/mp3Encoding", async (original) => ({
  ...(await original<typeof import("../../drive/mp3Encoding")>()),
  encodeUploadMp3: vi.fn(),
}));
vi.mock("../../drive/api", async (original) => ({
  ...(await original<typeof import("../../drive/api")>()),
  uploadFile: vi.fn(),
}));

// プレビューの中身は AudioFilePreview のテストで確かめる。
vi.mock("../../drive/AudioFilePreview", () => ({
  AudioFilePreview: ({
    item,
    readOnly,
    renderActions,
  }: {
    item: { id: number };
    readOnly?: boolean;
    renderActions?: (download: { pending: boolean }) => React.ReactNode;
  }) => (
    <>
      {renderActions?.({ pending: false })}
      <p>
        プレビュー {item.id}
        {readOnly && "（閲覧のみ）"}
      </p>
    </>
  ),
}));

const org = "/api/v1/organizations/13";
const submissionsPath = `${org}/ai_audio_submissions`;
const audio = (id: number, name: string, parent_id: number | null = null) => ({
  id,
  name,
  item_type: "file" as const,
  extension: "mp3",
  content_type: "audio/mpeg",
  file_size: 1_000_000,
  parent_id,
});
const job = (id: number, source: number, extra = {}) => ({
  id,
  source_id: source,
  source_name: `音声${source}`,
  processing_mode: "batch",
  state: "running",
  error_code: null,
  output_folder_id: null,
  processing_options: { transcription: "cloud", gemini: true },
  ...extra,
});
const submission = (id: string, extra = {}) => ({
  submission_id: id,
  processing_mode: "batch",
  started_at: "2026-12-20T03:00:00Z",
  state: "processing",
  source_count: 2,
  completed_count: 0,
  failed_count: 0,
  ...extra,
});

// takenNames は、ドライブに既にある端末の音声の名前。
let takenNames: string[];
const nameCheck = (url: string) => {
  const name = new URLSearchParams(url.split("?")[1]).get("name")!;
  const taken = takenNames.includes(name);
  return {
    available: !taken,
    name,
    filename: `${name}.mp3`,
    parent_id: null,
    extension: "mp3",
    conflict: taken ? { suggested_name: `${name}（1）` } : null,
  };
};

let maxSources: number;
let modes: { drive: boolean; batch: boolean };
let contentPlacement: boolean | undefined;
let naming: { naming_examples?: string[]; can_manage?: boolean };
let usage: { limit: number | null; used: number; remaining: number | null };
let history: ReturnType<typeof submission>[];
let jobs: ReturnType<typeof job>[];
let driveJobs: ReturnType<typeof job>[];
let access: {
  enabled: boolean;
  can_operate: boolean;
  operation_blockers?: string[];
};
let onStart: (body: { source_ids: number[]; submission_id: string }) => unknown;

const starts = () =>
  vi
    .mocked(apiRequest)
    .mock.calls.filter(
      ([url, init]) => url === submissionsPath && init?.method === "POST",
    )
    .map(([, init]) => init!.body as Record<string, unknown>);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  takenNames = [];
  maxSources = 3;
  modes = { drive: false, batch: true };
  contentPlacement = true;
  naming = {};
  usage = { limit: 5, used: 2, remaining: 3 };
  history = [];
  jobs = [];
  driveJobs = [];
  access = { enabled: true, can_operate: true };
  onStart = (body) => {
    jobs = body.source_ids.map((id) => job(id + 100, id));
    return { data: { ...submission(body.submission_id), jobs } };
  };
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  vi.mocked(uploadFile).mockReset();
  vi.mocked(encodeUploadMp3).mockReset();
  vi.mocked(apiRequest)
    .mockReset()
    .mockImplementation(async (url, init) => {
      await Promise.resolve();
      if (init?.method === "POST" && url === submissionsPath)
        return onStart(init.body as never);
      if (init?.method === "POST") return {};
      if (url.endsWith("/upload_policy"))
        return { data: { audio_only_uploads: false, force_mp3_uploads: false } };
      if (url.endsWith("/audio_preferences"))
        return {
          data: {
            ...access,
            audio_organizing: access.can_operate
              ? {
                  detection: "silence",
                  transcription: "cloud",
                  gemini: true,
                  content_placement: contentPlacement,
                }
              : null,
            processing_modes: modes,
            batch_max_sources: maxSources,
            ...naming,
          },
        };
      if (url.startsWith(`${submissionsPath}/`))
        return { data: { ...history[0], jobs } };
      if (url.startsWith(submissionsPath))
        return {
          data: history,
          meta: { next_before: null },
          usage: { ...usage, resets_at: "2026-12-26T00:00:00Z" },
        };
      if (url.includes("/ai_audio_jobs?scope=organization"))
        return { data: driveJobs, meta: { next_before: null } };
      if (url.includes("/ai_audio_jobs")) return { data: jobs };
      if (url === `${org}/drive_items?parent_id=7`) return [];
      if (url.startsWith(`${org}/drive_items/check_name`)) return nameCheck(url);
      if (url.startsWith(`${org}/drive_items`))
        return [
          { id: 7, name: "整理先", item_type: "directory" },
          audio(41, "朝"),
          audio(42, "昼"),
          { ...audio(43, "写真"), extension: "png", content_type: "image/png" },
        ];
      throw new Error(`unexpected ${url}`);
    });
});

function LocationProbe() {
  return <p>移動先 {useLocation().pathname}</p>;
}

function renderPage(user: object = {}) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <AuthContext.Provider
          value={
            {
              status: "authenticated",
              user: { id: 1, memberships: [], ...user },
            } as unknown as AuthContextValue
          }
        >
          <MemoryRouter initialEntries={["/organizations/13/ai-batch"]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/ai-batch"
                element={<BatchProcessingPage />}
              />
              <Route path="*" element={<LocationProbe />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function pickFromDrive(names: string[]) {
  fireEvent.click(await screen.findByRole("button", { name: "ドライブから選ぶ" }));
  const dialog = await screen.findByRole("dialog");
  for (const name of names)
    fireEvent.click(await within(dialog).findByRole("checkbox", { name }));
  expect(within(dialog).queryByText("写真.png")).not.toBeInTheDocument();
  fireEvent.click(
    within(dialog).getByRole("button", { name: `${names.length}件を追加` }),
  );
}

const startButton = () => screen.findByRole("button", { name: /一括処理を開始/ });

it("sends nothing until the start button, then starts every remaining source once", async () => {
  renderPage();
  expect(await startButton()).toBeDisabled();
  await pickFromDrive(["朝.mp3", "昼.mp3"]);
  expect(starts()).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "昼.mp3を一覧から外す" }));
  fireEvent.click(await startButton());

  await waitFor(() => expect(starts()).toHaveLength(1));
  expect(starts()[0]).toMatchObject({
    source_ids: [41],
    settings: { scope: "full", folder_mode: "none" },
  });
  expect(starts()[0]).not.toHaveProperty("settings.keep_names");
  expect(starts()[0]).not.toHaveProperty("destination_id");
  await waitFor(() =>
    expect(
      screen.queryByRole("list", { name: "処理する音声" }),
    ).not.toBeInTheDocument(),
  );
  expect(
    await screen.findByRole("region", { name: "AI素材整理の進捗" }),
  ).toBeInTheDocument();
});

it("collects the sources in the chosen folder before starting", async () => {
  renderPage();
  await pickFromDrive(["朝.mp3"]);
  fireEvent.click(screen.getByRole("radio", { name: "1つのフォルダに集める" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(await within(dialog).findByRole("button", { name: "整理先を開く" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "「整理先」に保存する" }));
  fireEvent.click(await startButton());
  await waitFor(() => expect(starts()).toHaveLength(1));
  const posts = vi
    .mocked(apiRequest)
    .mock.calls.filter(([, init]) => init?.method === "POST");
  expect(posts[0]).toEqual([
    `${org}/drive_items/bulk_move`,
    { method: "POST", body: { drive_item_ids: [41], parent_id: 7 } },
  ]);
});

const byContent = () => screen.getByRole("radio", { name: "既存フォルダに振り分ける" });
const sameFolder = () =>
  screen.getByRole("radio", { name: "それぞれの音声と同じフォルダ" });
const supplement =
  "新しいフォルダは作成しません。該当するフォルダがない場合は、ドライブ直下に保存します。";

it("内容に合う既存のフォルダへの振り分けを、保存形式と一緒に依頼する", async () => {
  renderPage();
  await pickFromDrive(["朝.mp3"]);
  expect(sameFolder()).toBeChecked();
  expect(screen.queryByText(supplement)).not.toBeInTheDocument();
  fireEvent.click(byContent());
  expect(byContent()).toBeChecked();
  expect(sameFolder()).not.toBeChecked();
  expect(screen.getByText(supplement)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "個別の素材ファイルに分割する" }));
  fireEvent.click(await startButton());
  await waitFor(() => expect(starts()).toHaveLength(1));
  expect(starts()[0].settings).toMatchObject({
    scope: "full",
    folder_mode: "existing",
  });
  expect(starts()[0].settings).not.toHaveProperty("naming_only");
});

it("振り分けに必要な素材解析を一緒に有効にし、解析を外すと元のフォルダに戻す", async () => {
  renderPage();
  const analysis = await screen.findByRole("checkbox", {
    name: "素材の内容を解析する",
  });
  fireEvent.click(analysis);
  expect(analysis).not.toBeChecked();
  fireEvent.click(byContent());
  expect(analysis).toBeChecked();
  expect(
    screen.getByText("保存先の振り分けに必要な素材解析を有効にしました。"),
  ).toBeInTheDocument();
  fireEvent.click(analysis);
  expect(sameFolder()).toBeChecked();
  expect(
    screen.getByText(
      "素材解析を無効にしたため、保存先を「それぞれの音声と同じフォルダ」に戻しました。",
    ),
  ).toBeInTheDocument();
});

it.each([false, undefined])(
  "組織で使えない（content_placement: %s）ときは、振り分けを選べない",
  async (value) => {
    contentPlacement = value;
    renderPage();
    await screen.findByRole("radio", { name: "それぞれの音声と同じフォルダ" });
    expect(byContent()).toBeDisabled();
    expect(
      screen.getByText("既存フォルダへの振り分けは組織の設定で利用できません。"),
    ).toBeInTheDocument();
  },
);

it("保存先の図は、フォルダの違いを名前で示し、保存形式を中の音声に反映する", async () => {
  renderPage();
  await screen.findByRole("radio", { name: "それぞれの音声と同じフォルダ" });
  const figure = (radio: HTMLElement) => radio.closest("label")!.querySelector("svg")!;
  const gather = screen.getByRole("radio", { name: "1つのフォルダに集める" });
  const folders = (radio: HTMLElement) =>
    [...figure(radio).querySelectorAll("text")].map((text) => text.textContent);
  // 図の中の、素材の色の並び。左の2フォルダ、右のフォルダの順。
  const materials = (radio: HTMLElement) =>
    [...figure(radio).querySelectorAll('g[class^="option-figure-material"]')].map(
      (wave) => Number(wave.getAttribute("class")!.slice(-1)),
    );
  expect(folders(sameFolder())).toEqual(["6月", "7月", "6月", "7月"]);
  expect(folders(gather)).toEqual(["6月", "7月", "まとめ"]);
  expect(folders(byContent())).toEqual(["6月", "7月", "会議", "案内"]);
  const cards = [sameFolder(), gather, byContent()];
  const fileCount = (radio: HTMLElement) =>
    figure(radio).querySelectorAll(".option-figure-file").length;
  // 分割しなければ、保存する前と同じ音声のまま入る。
  for (const radio of cards) {
    expect(materials(radio)).toEqual([0, 1, 2, 0, 1, 2]);
    expect(fileCount(radio)).toBe(4);
  }
  fireEvent.click(screen.getByRole("radio", { name: "個別の素材ファイルに分割する" }));
  // 6月の音声は2つの素材ファイルになる。奥のファイルから描く。
  for (const radio of cards) {
    expect(materials(radio)).toEqual([0, 1, 2, 1, 0, 2]);
    expect(fileCount(radio)).toBe(5);
    expect(figure(radio).querySelector(".option-figure-range")).toBeNull();
  }
});

it("reuses the submission id when a lost reply is sent again", async () => {
  const reply = onStart;
  onStart = () => {
    throw new Error("通信に失敗しました。");
  };
  renderPage();
  await pickFromDrive(["朝.mp3"]);
  fireEvent.click(await startButton());
  await waitFor(() => expect(starts()).toHaveLength(1));
  // 失敗しても、選んだ音声は残る。
  expect(screen.getByText("朝.mp3")).toBeInTheDocument();
  await waitFor(async () => expect(await startButton()).toBeEnabled());
  onStart = reply;
  fireEvent.click(await startButton());
  await waitFor(() => expect(starts()).toHaveLength(2));
  expect(starts()[1].submission_id).toBe(starts()[0].submission_id);
});

it.each([
  { limit: 2, used: 2, remaining: 0, text: /2 \/ 2 回（残り 0 回/, enabled: false },
  { limit: 0, used: 0, remaining: 0, text: /0 \/ 0 回/, enabled: false },
  { limit: null, used: 9, remaining: null, text: /9 回（上限なし）/, enabled: true },
])("shows the tenant's runs for limit $limit", async ({ text, enabled, ...value }) => {
  usage = value;
  renderPage();
  expect(await screen.findByText(text)).toBeInTheDocument();
  await pickFromDrive(["朝.mp3"]);
  expect(await startButton()).toHaveProperty("disabled", !enabled);
});

it("keeps history but offers no start when the batch entry is closed", async () => {
  modes = { drive: true, batch: false };
  history = [submission("a", { state: "completed_with_errors", failed_count: 1 })];
  jobs = [job(1, 41, { state: "completed", generated_count: 0, output_folder_id: 9 })];
  renderPage();
  expect(await screen.findByText("一部失敗")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /一括処理を開始/ }),
  ).not.toBeInTheDocument();
  // 最新の1件は、開かなくても結果へのリンクが出ている。
  expect(
    await screen.findByRole("link", { name: "保存先フォルダを開く" }),
  ).toHaveAttribute("href", "/organizations/13/drive/folder/9");
  const row = screen.getByRole("button", {
    name: /一部失敗.*0 \/ 2 件完了・失敗 1 件/,
  });
  expect(row).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(row);
  expect(row).toHaveAttribute("aria-expanded", "false");
  expect(
    screen.queryByRole("link", { name: "保存先フォルダを開く" }),
  ).not.toBeInTheDocument();
});

it.each([
  { parent: 7, path: "/organizations/13/drive/folder/7" },
  { parent: null, path: "/organizations/13/drive" },
])("opens the audio's current folder $path from the history", async (place) => {
  history = [submission("a", { state: "completed" })];
  jobs = [job(1, 41, { state: "completed", generated_count: 0 })];
  const reply = vi.mocked(apiRequest).getMockImplementation()!;
  vi.mocked(apiRequest).mockImplementation(async (url, init) =>
    url === `${org}/drive_items/41` ? audio(41, "朝", place.parent) : reply(url, init),
  );
  renderPage();
  expect(await screen.findByRole("link", { name: "元音声を開く" })).toHaveAttribute(
    "href",
    "/organizations/13/drive?audioPreview=41",
  );
  fireEvent.click(screen.getByRole("button", { name: "保存先フォルダを開く" }));
  expect(await screen.findByText(`移動先 ${place.path}`)).toBeInTheDocument();
});

const material = (position: number, extra = {}) => ({
  id: 900 + position,
  drive_item_id: 500 + position,
  name: `素材${position}.mp3`,
  position,
  start_ms: (position - 1) * 1000,
  end_ms: position * 1000,
  state: "available",
  ...extra,
});

function replyMaterials(reply: (query: URLSearchParams) => unknown) {
  const base = vi.mocked(apiRequest).getMockImplementation()!;
  vi.mocked(apiRequest).mockImplementation(async (url, init) => {
    if (url.includes("/materials?"))
      return reply(new URLSearchParams(url.split("?")[1]));
    if (url === `${org}/drive_items/501`) return audio(501, "素材1");
    if (url === `${org}/drive_items/502`) throw new Error("not found");
    return base(url, init);
  });
}

it("lists a batch's materials by recording and previews one without leaving the page", async () => {
  history = [submission("a", { state: "completed", material_count: 6 })];
  jobs = [
    job(1, 41, { state: "completed", material_count: 5 }),
    job(2, 42, { state: "completed", material_count: 1 }),
  ];
  const requested: string[] = [];
  replyMaterials((query) => {
    requested.push(query.toString());
    if (query.get("job_id") === "2")
      return { data: [material(9)], meta: { next_after: null } };
    return query.get("after") === "0"
      ? {
          data: [material(1), material(2), material(3, { state: "trashed" })],
          meta: { next_after: 3 },
        }
      : {
          data: [
            material(4, { state: "deleted", drive_item_id: null, name: null }),
            material(5, { state: "unavailable", drive_item_id: null, name: null }),
          ],
          meta: { next_after: null },
        };
  });
  renderPage();
  expect(await screen.findByText(/素材 6 件/)).toBeInTheDocument();
  // 押すまでは素材を読まない。
  const source = await screen.findByRole("button", { name: /音声41.*素材 5 件/ });
  expect(source).toHaveAttribute("aria-expanded", "false");
  expect(requested).toEqual([]);

  fireEvent.click(source);
  const first = await screen.findByRole("list", { name: "音声41から生成した素材" });
  expect(requested).toEqual(["job_id=1&after=0"]);
  fireEvent.click(screen.getByRole("button", { name: "さらに表示（残り 2 件）" }));
  expect(await within(first).findByText("素材 4")).toBeInTheDocument();
  expect(within(first).getByText("ゴミ箱・0:02〜0:03")).toBeInTheDocument();
  expect(within(first).getByText("完全に削除済み・0:03〜0:04")).toBeInTheDocument();
  expect(within(first).getByText("別の組織へ移動済み・0:04〜0:05")).toBeInTheDocument();
  // 開けるのは、利用できる素材だけ。
  expect(within(first).getAllByRole("button")).toHaveLength(2);

  fireEvent.click(screen.getByRole("button", { name: /音声42.*素材 1 件/ }));
  expect(
    within(
      await screen.findByRole("list", { name: "音声42から生成した素材" }),
    ).getByRole("button", { name: "素材9.mp3" }),
  ).toBeInTheDocument();

  fireEvent.click(within(first).getByRole("button", { name: "素材1.mp3" }));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText("プレビュー 501")).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
  expect(screen.queryByText("プレビュー 501")).not.toBeInTheDocument();
  expect(first).toBeInTheDocument();

  fireEvent.click(within(first).getByRole("button", { name: "素材2.mp3" }));
  expect(await screen.findByText(/この素材を開けません/)).toBeInTheDocument();
});

it("renames a previewed material without closing it and updates the history", async () => {
  history = [submission("a", { state: "completed", material_count: 1 })];
  jobs = [job(1, 41, { state: "completed", material_count: 1 })];
  let name = "素材1";
  replyMaterials(() => ({
    data: [material(1, { name: `${name}.mp3` })],
    meta: { next_after: null },
  }));
  const base = vi.mocked(apiRequest).getMockImplementation()!;
  vi.mocked(apiRequest).mockImplementation((url, init) => {
    if (url !== `${org}/drive_items/501`) return base(url, init);
    if (init?.method === "PATCH") name = (init.body as { name: string }).name;
    return Promise.resolve(audio(501, name));
  });
  renderPage();
  const list = await screen.findByRole("list", { name: "音声41から生成した素材" });
  fireEvent.click(within(list).getByRole("button", { name: "素材1.mp3" }));

  const dialog = await screen.findByRole("dialog", { name: "素材1" });
  const operations = within(dialog).getByRole("group", { name: "ファイルの操作" });
  expect(
    within(operations)
      .getAllByRole("button")
      .map(({ textContent }) => textContent),
  ).toEqual(["ダウンロード", "移動", "外部公開", "タグを編集", "名前を変更"]);

  fireEvent.click(within(operations).getByRole("button", { name: "名前を変更" }));
  const form = await screen.findByRole("dialog", { name: "名前を変更" });
  fireEvent.change(within(form).getByLabelText("名前"), {
    target: { value: "車内放送" },
  });
  fireEvent.click(within(form).getByRole("button", { name: "変更" }));

  expect(await screen.findByRole("dialog", { name: "車内放送" })).toBe(dialog);
  await waitFor(() => expect(form).not.toHaveAttribute("open"));
  expect(within(dialog).getByText("プレビュー 501")).toBeInTheDocument();
  expect(
    await within(list).findByRole("button", { name: "車内放送.mp3" }),
  ).toBeInTheDocument();
});

it.each([
  { label: "an API without counts", extra: {} },
  { label: "a batch that generated nothing", extra: { material_count: 0 } },
  { label: "a running batch", extra: { material_count: 3, state: "processing" } },
])("offers no materials for $label", async ({ extra }) => {
  history = [submission("a", { state: "completed", ...extra })];
  jobs = [
    job(1, 41, {
      state: "completed",
      ...extra,
      ...("state" in extra ? { state: "running" } : {}),
    }),
  ];
  renderPage();
  expect(await screen.findByRole("link", { name: "元音声を開く" })).toBeInTheDocument();
  const past = screen.getByRole("region", { name: "履歴" });
  expect(
    within(past).queryByRole("button", { name: /音声41/ }),
  ).not.toBeInTheDocument();
});

it("opens batches independently, and a single recording's materials with its batch", async () => {
  history = [
    submission("a", { state: "completed", material_count: 1 }),
    submission("b", { state: "failed", material_count: 0 }),
  ];
  jobs = [job(1, 41, { state: "completed", material_count: 1 })];
  replyMaterials(() => ({ data: [material(1)], meta: { next_after: null } }));
  renderPage();
  // 開く前でも、状態と件数が分かる。
  const second = await screen.findByRole("button", { name: /失敗.*素材 0 件/ });
  expect(second).toHaveAttribute("aria-expanded", "false");
  expect(await screen.findByRole("button", { name: "素材1.mp3" })).toBeInTheDocument();
  fireEvent.click(second);
  expect(second).toHaveAttribute("aria-expanded", "true");
  expect(
    screen.getByRole("button", { name: /完了.*素材 1 件/, expanded: true }),
  ).not.toBe(second);
});

it("restores running work and the unsent selection after a reload", async () => {
  const first = renderPage();
  await pickFromDrive(["朝.mp3"]);
  await screen.findByRole("list", { name: "処理する音声" });
  first.unmount();
  jobs = [
    job(1, 42, {
      state: "completed",
      generated_count: 1,
      analysis_running: true,
      waiting_for_submission: true,
    }),
  ];
  history = [submission("a")];
  renderPage();
  expect(await screen.findByText("朝.mp3")).toBeInTheDocument();
  const progress = await screen.findByRole("region", { name: "AI素材整理の進捗" });
  expect(within(progress).getByText("ほかの音声の準備待ち")).toBeInTheDocument();
  expect(apiRequest).toHaveBeenCalledWith(
    `${org}/ai_audio_jobs?processing_mode=batch`,
    expect.anything(),
  );
});

it("blocks the start on a failed upload until it is retried", async () => {
  vi.mocked(uploadFile)
    .mockRejectedValueOnce(new Error("保存容量の上限を超えています"))
    .mockResolvedValueOnce(audio(50, "端末"));
  renderPage();
  fireEvent.change(await screen.findByLabelText("一括処理する音声ファイル"), {
    target: {
      files: [new File(["a"], "端末.mp3"), new File(["b"], "メモ.txt")],
    },
  });
  expect(await screen.findByRole("alert")).toHaveTextContent("保存容量の上限");
  expect(await startButton()).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "再試行" }));
  await waitFor(async () => expect(await startButton()).toBeEnabled());
  expect(uploadFile).toHaveBeenCalledTimes(2);
  expect(starts()).toHaveLength(0);
});

it("再試行では同じアップロードIDを、別の音声には別のIDを送る", async () => {
  vi.mocked(uploadFile)
    .mockRejectedValueOnce(new Error("アップロードに失敗しました。"))
    .mockResolvedValueOnce(audio(51, "二"))
    .mockResolvedValueOnce(audio(50, "一"));
  renderPage();
  fireEvent.change(await screen.findByLabelText("一括処理する音声ファイル"), {
    target: { files: [new File(["a"], "一.mp3"), new File(["b"], "二.mp3")] },
  });
  fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
  await waitFor(async () => expect(await startButton()).toBeEnabled());
  const sent = vi
    .mocked(uploadFile)
    .mock.calls.map(([input]) => [input.name, input.clientUploadId]);
  const [[, first], [, second]] = sent;
  expect(sent).toEqual([
    ["一", first],
    ["二", second],
    ["一", first],
  ]);
  expect(second).not.toBe(first);
  // サーバーは、この形でないIDを無視する。
  for (const id of [first, second])
    expect(id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
});

it("同名の音声があれば番号を付けて保存し、その名前で処理できる", async () => {
  takenNames = ["朝"];
  vi.mocked(uploadFile).mockResolvedValue(audio(50, "朝（1）"));
  renderPage();
  fireEvent.change(await screen.findByLabelText("一括処理する音声ファイル"), {
    target: { files: [new File(["a"], "朝.mp3")] },
  });
  expect(await screen.findByText("朝（1）.mp3")).toBeVisible();
  expect(uploadFile).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: "朝（1）" }),
  );
  expect(await startButton()).toBeEnabled();
});

it("続けて追加しても、画面全体で同時に4件までしか送らない", async () => {
  maxSources = 10;
  const finish: (() => void)[] = [];
  vi.mocked(uploadFile).mockImplementation(
    ({ name }) =>
      new Promise((resolve) => {
        const id = 50 + finish.length;
        finish.push(() => resolve(audio(id, name)));
      }),
  );
  renderPage();
  const input = await screen.findByLabelText("一括処理する音声ファイル");
  for (const names of [
    ["一", "二", "三"],
    ["四", "五", "六"],
  ])
    fireEvent.change(input, {
      target: { files: names.map((name) => new File(["a"], `${name}.mp3`)) },
    });
  await waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(4));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(uploadFile).toHaveBeenCalledTimes(4);
  expect(screen.getAllByText("アップロード待ち")).toHaveLength(2);

  // 待っている間に外した音声は送らず、次の音声が空いた枠を使う。
  fireEvent.click(screen.getByRole("button", { name: "五.mp3を一覧から外す" }));
  finish[0]();
  await waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(5));
  expect(vi.mocked(uploadFile).mock.lastCall?.[0].name).toBe("六");
  finish.forEach((done) => done());
  await waitFor(async () => expect(await startButton()).toBeEnabled());
});

it("枠が空くまで待つ再試行は、重ねて始められない", async () => {
  maxSources = 10;
  vi.mocked(uploadFile)
    .mockImplementation(() => new Promise(() => {}))
    .mockRejectedValueOnce(new Error("アップロードに失敗しました。"));
  renderPage();
  fireEvent.change(await screen.findByLabelText("一括処理する音声ファイル"), {
    target: {
      files: [1, 2, 3, 4, 5].map((n) => new File(["a"], `${n}.mp3`)),
    },
  });
  await waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(5));
  fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
  expect(screen.queryByRole("button", { name: "再試行" })).toBeNull();
  expect(screen.getByText("アップロード待ち")).toBeVisible();
  expect(uploadFile).toHaveBeenCalledTimes(5);
});

// 送った統計を、追加・再試行ごとの開始と最後の更新の組にする。
const uploadMetrics = () => {
  const calls = vi
    .mocked(apiRequest)
    .mock.calls.filter(([url]) => url.startsWith(`${org}/upload_metrics`))
    .map(([url, init]) => ({
      url,
      method: init?.method,
      body: init!.body as Record<string, unknown>,
    }));
  return calls
    .filter(({ method }) => method === "POST")
    .map(({ body }) => ({
      start: body,
      end: calls
        .filter(
          ({ url, method }) =>
            method === "PATCH" && url.endsWith(`/${String(body.upload_session_id)}`),
        )
        .at(-1)?.body,
    }));
};

it("アップロードの統計を、変換後の容量・失敗・再試行も含めて記録する", async () => {
  const original = vi.mocked(apiRequest).getMockImplementation()!;
  vi.mocked(apiRequest).mockImplementation((url, init) =>
    url.endsWith("/upload_policy")
      ? Promise.resolve({
          data: { audio_only_uploads: false, force_mp3_uploads: true },
        })
      : original(url, init),
  );
  vi.mocked(encodeUploadMp3).mockResolvedValue(new File(["mp3"], "録音.mp3"));
  vi.mocked(uploadFile)
    .mockResolvedValueOnce(audio(50, "朝"))
    .mockRejectedValueOnce(new ApiError(503, "保存できません", [], "storage_error"))
    .mockResolvedValueOnce(audio(51, "録音"));
  renderPage();
  fireEvent.change(await screen.findByLabelText("一括処理する音声ファイル"), {
    target: {
      files: [new File(["a"], "朝.mp3"), new File(["wavwav"], "録音.wav")],
    },
  });
  fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
  await waitFor(() => expect(uploadMetrics()[1]?.end).toBeDefined());

  const [added, retried] = uploadMetrics();
  expect(added.start).toMatchObject({
    upload_kind: "multiple",
    total_files: 2,
    total_bytes: 7,
  });
  expect(added.end).toMatchObject({
    status: "completed_with_errors",
    total_bytes: 4,
    completed_files: 1,
    completed_bytes: 1,
    failed_files: 1,
    retry_count: 0,
    error_code_counts: { storage_error: 1 },
  });
  expect(retried.end).toMatchObject({
    status: "completed",
    completed_files: 1,
    completed_bytes: 3,
    retry_count: 1,
  });
  // サーバー側の処理時間も、同じ統計に結び付ける。
  expect(
    vi.mocked(uploadFile).mock.calls.map(([input]) => input.uploadSessionId),
  ).toEqual([
    added.start.upload_session_id,
    added.start.upload_session_id,
    retried.start.upload_session_id,
  ]);
});

it("送信中に一覧から外した音声は、失敗ではなく中止として記録する", async () => {
  vi.mocked(uploadFile).mockImplementation(
    ({ signal }) =>
      new Promise((_, reject) =>
        signal!.addEventListener("abort", () =>
          reject(new DOMException("中止", "AbortError")),
        ),
      ),
  );
  renderPage();
  fireEvent.change(await screen.findByLabelText("一括処理する音声ファイル"), {
    target: { files: [new File(["a"], "朝.mp3")] },
  });
  await waitFor(() => expect(uploadFile).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "朝.mp3を一覧から外す" }));
  await waitFor(() =>
    expect(uploadMetrics()[0]?.end).toMatchObject({
      status: "cancelled",
      cancelled_files: 1,
    }),
  );
});

const dropZone = () => screen.findByRole("group", { name: "音声の追加" });
const dragged = (files: File[]) => ({ dataTransfer: { types: ["Files"], files } });

it("converts WAV before uploading into the batch when required", async () => {
  const original = vi.mocked(apiRequest).getMockImplementation()!;
  vi.mocked(apiRequest).mockImplementation((url, init) =>
    url.endsWith("/upload_policy")
      ? Promise.resolve({
          data: { audio_only_uploads: false, force_mp3_uploads: true },
        })
      : original(url, init),
  );
  const mp3 = new File(["mp3"], "録音.mp3", { type: "audio/mpeg" });
  vi.mocked(encodeUploadMp3).mockResolvedValue(mp3);
  vi.mocked(uploadFile).mockResolvedValue(audio(50, "録音"));
  renderPage();
  const zone = await dropZone();
  await waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(`${org}/upload_policy`, expect.anything()),
  );
  fireEvent.drop(zone, dragged([new File(["wav"], "録音.wav")]));
  await waitFor(() =>
    expect(uploadFile).toHaveBeenCalledWith(
      expect.objectContaining({ file: mp3, name: "録音" }),
    ),
  );
  // File は中身を比べられないので、送ったのが変換後の実体であることを確かめる。
  expect(vi.mocked(uploadFile).mock.lastCall?.[0].file).toBe(mp3);
});

it("waits for the upload policy and converts a WAV dropped before it arrives", async () => {
  const original = vi.mocked(apiRequest).getMockImplementation()!;
  let answer!: (value: unknown) => void;
  const pending = new Promise((resolve) => (answer = resolve));
  vi.mocked(apiRequest).mockImplementation((url, init) =>
    url.endsWith("/upload_policy") ? pending : original(url, init),
  );
  const mp3 = new File(["mp3"], "録音.mp3", { type: "audio/mpeg" });
  vi.mocked(encodeUploadMp3).mockResolvedValue(mp3);
  vi.mocked(uploadFile).mockResolvedValue(audio(50, "録音"));
  renderPage();
  fireEvent.drop(await dropZone(), dragged([new File(["wav"], "録音.wav")]));
  await screen.findByText(/アップロード中 0%/);
  expect(uploadFile).not.toHaveBeenCalled();
  answer({ data: { audio_only_uploads: false, force_mp3_uploads: true } });
  await waitFor(() => expect(vi.mocked(uploadFile).mock.lastCall?.[0].file).toBe(mp3));
  expect(uploadFile).toHaveBeenCalledTimes(1);
});

it("does not convert again when only the transfer is retried", async () => {
  const original = vi.mocked(apiRequest).getMockImplementation()!;
  vi.mocked(apiRequest).mockImplementation((url, init) =>
    url.endsWith("/upload_policy")
      ? Promise.resolve({
          data: { audio_only_uploads: false, force_mp3_uploads: true },
        })
      : original(url, init),
  );
  const mp3 = new File(["mp3"], "録音.mp3", { type: "audio/mpeg" });
  vi.mocked(encodeUploadMp3).mockResolvedValue(mp3);
  vi.mocked(uploadFile)
    .mockRejectedValueOnce(new Error("通信に失敗しました"))
    .mockResolvedValueOnce(audio(50, "録音"));
  renderPage();
  fireEvent.drop(await dropZone(), dragged([new File(["wav"], "録音.wav")]));
  fireEvent.click(await screen.findByRole("button", { name: /再試行/ }));
  await waitFor(() => expect(uploadFile).toHaveBeenCalledTimes(2));
  expect(vi.mocked(uploadFile).mock.lastCall?.[0].file).toBe(mp3);
  expect(encodeUploadMp3).toHaveBeenCalledTimes(1);
});

it("refetches the policy after a rejection so that a retry converts the WAV", async () => {
  const original = vi.mocked(apiRequest).getMockImplementation()!;
  let forced = false;
  vi.mocked(apiRequest).mockImplementation((url, init) =>
    url.endsWith("/upload_policy")
      ? Promise.resolve({
          data: { audio_only_uploads: false, force_mp3_uploads: forced },
        })
      : original(url, init),
  );
  const mp3 = new File(["mp3"], "録音.mp3", { type: "audio/mpeg" });
  vi.mocked(encodeUploadMp3).mockResolvedValue(mp3);
  vi.mocked(uploadFile)
    .mockImplementationOnce(() => {
      forced = true;
      return Promise.reject(
        new ApiError(415, "MP3が必要です", [], "mp3_upload_required"),
      );
    })
    .mockResolvedValueOnce(audio(50, "録音"));
  renderPage();
  const zone = await dropZone();
  await waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(`${org}/upload_policy`, expect.anything()),
  );
  // 強制なしの応答が画面に届いてから落とす。
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  fireEvent.drop(zone, dragged([new File(["wav"], "録音.wav")]));
  fireEvent.click(await screen.findByRole("button", { name: /再試行/ }));
  await waitFor(() => expect(vi.mocked(uploadFile).mock.lastCall?.[0].file).toBe(mp3));
});

it("uploads every dropped file through the same checks as the file chooser", async () => {
  vi.mocked(uploadFile)
    .mockResolvedValueOnce(audio(50, "一"))
    .mockResolvedValueOnce(audio(51, "二"));
  renderPage();
  const zone = await dropZone();
  fireEvent.drop(
    zone,
    dragged([
      new File(["a"], "一.mp3"),
      new File(["b"], "二.WAV"),
      new File(["c"], "メモ.txt"),
    ]),
  );
  expect(await screen.findByText(/1件を除きました/)).toBeInTheDocument();
  await waitFor(async () => expect(await startButton()).toBeEnabled());
  expect(vi.mocked(uploadFile).mock.calls.map(([input]) => input)).toEqual([
    expect.objectContaining({ organizationId: 13, name: "一", parentId: null }),
    expect.objectContaining({ organizationId: 13, name: "二", parentId: null }),
  ]);
  // 端末から追加・ドライブから選ぶ も、これまでどおり使える。
  expect(screen.getByRole("button", { name: "端末から追加" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "ドライブから選ぶ" })).toBeEnabled();
});

it("rejects a drop over the source limit without uploading anything", async () => {
  renderPage();
  fireEvent.drop(
    await dropZone(),
    dragged([1, 2, 3, 4].map((n) => new File(["a"], `${n}.mp3`))),
  );
  expect(
    await screen.findByText("一度に処理できる音声は 3 件までです。"),
  ).toBeInTheDocument();
  expect(uploadFile).not.toHaveBeenCalled();
});

it("highlights the drop zone until the files leave it", async () => {
  renderPage();
  const zone = await dropZone();
  const child = within(zone).getByRole("button", { name: "端末から追加" });
  fireEvent.dragEnter(zone, { dataTransfer: { types: ["text/plain"], files: [] } });
  expect(zone).not.toHaveClass("batch-dropzone-active");

  fireEvent.dragEnter(zone, dragged([]));
  fireEvent.dragEnter(child, dragged([]));
  fireEvent.dragLeave(zone, dragged([]));
  expect(zone).toHaveClass("batch-dropzone-active");
  expect(within(zone).getByRole("status")).toHaveTextContent("ドロップして音声を追加");
  fireEvent.dragLeave(child, dragged([]));
  expect(zone).not.toHaveClass("batch-dropzone-active");
});

it("keeps the page open when files are dropped outside the zone", async () => {
  renderPage();
  await dropZone();
  // false は、ブラウザーがファイルを開く既定の動作を止めたことを表す。
  expect(fireEvent.drop(document.body, dragged([new File(["a"], "一.mp3")]))).toBe(
    false,
  );
  expect(uploadFile).not.toHaveBeenCalled();
});

const failedJob = (id: number, extra = {}) =>
  job(id, id, {
    state: "failed",
    error_code: "split_failed",
    failure: { stage: "split", code: "split_failed", retryable: true },
    ...extra,
  });
const calls = () => vi.mocked(apiRequest).mock.calls;

it("lets a system administrator outside the organization read everyone's runs without operating them", async () => {
  access = { enabled: true, can_operate: false, operation_blockers: ["not_member"] };
  modes = { drive: false, batch: false };
  const origin = { started_by: { id: 5, name: "佐藤" }, operable: false };
  history = [submission("a", { state: "failed", failed_count: 1, ...origin })];
  jobs = [failedJob(101, origin)];
  driveJobs = [
    failedJob(201, {
      ...origin,
      processing_mode: "drive",
      started_at: "2026-12-20T03:00:00Z",
    }),
  ];
  renderPage({ system_admin: true });

  expect(
    await screen.findByText(/所属していないため、.*編集はできません/),
  ).toBeInTheDocument();
  expect(screen.queryByText(/無効/)).not.toBeInTheDocument();
  expect(await screen.findByText("音声101")).toBeInTheDocument();
  expect(screen.getByText("佐藤")).toBeInTheDocument();
  const drive = screen.getByRole("region", { name: "ドライブから始めた処理" });
  expect(await within(drive).findByText("音声201")).toBeInTheDocument();
  expect(within(drive).getByText(/佐藤・.*失敗しました/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /開始|再試行/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "音声の追加" })).not.toBeInTheDocument();
  // 進捗を動かす既定の一覧は読まず、書き込みもしない。
  expect(calls().some(([url]) => url.includes("/ai_audio_jobs?processing_mode"))).toBe(
    false,
  );
  expect(calls().every(([, init]) => !init?.method || init.method === "GET")).toBe(
    true,
  );
});

it("offers a retry only for the runs the system administrator started", async () => {
  history = [submission("a", { state: "failed", failed_count: 2 })];
  jobs = [
    failedJob(101, { started_by: { id: 5, name: "佐藤" }, operable: false }),
    failedJob(102, { started_by: { id: 1, name: "本人" }, operable: true }),
  ];
  renderPage({ system_admin: true });
  const section = await screen.findByRole("region", { name: "履歴" });
  const others = (await within(section).findByText("音声101")).closest("li")!;
  const own = within(section).getByText("音声102").closest("li")!;
  expect(within(others).queryByRole("button", { name: "再試行" })).toBeNull();
  expect(within(own).getByRole("button", { name: "再試行" })).toBeEnabled();
});

it("does not ask for everyone's runs as a member", async () => {
  renderPage();
  expect(await screen.findByText("まだ一括処理を行っていません。")).toBeInTheDocument();
  expect(screen.queryByText("ドライブから始めた処理")).not.toBeInTheDocument();
  expect(calls().some(([url]) => url.includes("scope=organization"))).toBe(false);
});

it.each([
  [["ai_disabled"], "この組織のAI機能が無効になっているため、", /所属していない/],
  [
    ["ai_disabled", "not_member"],
    "この組織に所属していない、この組織のAI機能が無効になっているため、",
    undefined,
  ],
  [["future_reason"], "処理の開始・再試行と、本文の編集はできません。", /ため、/],
])(
  "tells a system administrator why the page is read-only: %s",
  async (operation_blockers, text, absent) => {
    access = { enabled: true, can_operate: false, operation_blockers };
    modes = { drive: false, batch: false };
    history = [submission("a", { state: "completed", completed_count: 2 })];
    jobs = [job(101, 1, { state: "completed" })];
    renderPage({ system_admin: true });
    const note = await screen.findByText(/編集はできません/);
    expect(note.textContent?.startsWith(text)).toBe(true);
    if (absent) expect(note).not.toHaveTextContent(absent);
    expect(await screen.findByText("音声1")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /処理を開始/ }),
    ).not.toBeInTheDocument();
  },
);

it("keeps two members' runs apart when they share a submission id", async () => {
  access = { enabled: true, can_operate: false, operation_blockers: ["not_member"] };
  const done = { state: "completed", completed_count: 1, source_count: 1 };
  const runs = [
    submission("same", { id: 22, started_by: { id: 6, name: "鈴木" }, ...done }),
    submission("same", { id: 21, started_by: { id: 5, name: "佐藤" }, ...done }),
  ];
  const details: Record<string, ReturnType<typeof job>> = {
    22: job(202, 72, { state: "completed", material_count: 1 }),
    21: job(201, 71, { state: "completed", material_count: 1 }),
  };
  const fallback = vi.mocked(apiRequest).getMockImplementation()!;
  vi.mocked(apiRequest).mockImplementation(async (url, init) => {
    const [, id, materials] =
      /ai_audio_submissions\/(\w+)(\/materials)?/.exec(url) ?? [];
    if (!id) return fallback(url, init);
    if (materials)
      return {
        data: [
          {
            id: Number(id),
            drive_item_id: null,
            name: `素材${id}`,
            position: 1,
            start_ms: 0,
            end_ms: 1000,
            state: "deleted",
          },
        ],
        meta: { next_after: null },
      };
    return {
      data: {
        ...runs.find((run) => String((run as { id?: number }).id) === id),
        jobs: [details[id]],
      },
    };
  });
  history = runs;
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  renderPage({ system_admin: true });

  // 最新の1件だけを開き、同じ送信IDのもう1件を一緒に開かない。
  expect(await screen.findByText("素材22")).toBeInTheDocument();
  expect(screen.getByText("音声72")).toBeInTheDocument();
  expect(screen.queryByText("音声71")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /佐藤/ }));
  expect(await screen.findByText("素材21")).toBeInTheDocument();
  expect(screen.getByText("音声71")).toBeInTheDocument();
  expect(screen.getByText("素材22")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /鈴木/ }));
  expect(screen.queryByText("素材22")).not.toBeInTheDocument();
  expect(screen.getByText("素材21")).toBeInTheDocument();
  // React のキーの重複の警告が出ていない。
  expect(
    errors.mock.calls.filter(([message]) => /same key/.test(String(message))),
  ).toEqual([]);
  errors.mockRestore();
});

it("shows no history to a member where the organization's AI is turned off", async () => {
  access = { enabled: false, can_operate: false, operation_blockers: ["ai_disabled"] };
  renderPage();
  expect(await screen.findByText("この組織では利用できません")).toBeInTheDocument();
  expect(calls().some(([url]) => url.startsWith(submissionsPath))).toBe(false);
});

describe("アップロード直後の音声の受け取り", () => {
  const path = "/organizations/13/ai-batch";
  const names = () =>
    within(screen.getByRole("list", { name: "処理する音声" }))
      .getAllByRole("listitem")
      .map((row) => row.querySelector(".batch-source-name")!.textContent);

  // BrowserRouter は履歴の state を window.history に置くので、unmount して描画し直すと再読み込みと同じになる。
  function renderFromHistory() {
    return render(
      <StrictMode>
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <ToastProvider>
            <AuthContext.Provider
              value={
                {
                  status: "authenticated",
                  user: { id: 1, memberships: [] },
                } as unknown as AuthContextValue
              }
            >
              <BrowserRouter>
                <Routes>
                  <Route
                    path="/organizations/:organizationId/ai-batch"
                    element={<BatchProcessingPage />}
                  />
                </Routes>
              </BrowserRouter>
            </AuthContext.Provider>
          </ToastProvider>
        </QueryClientProvider>
      </StrictMode>,
    );
  }
  const arrive = (organizationId: number, items: DriveItem[]) =>
    window.history.replaceState(
      { usr: batchHandoffState(organizationId, items), key: "handoff" },
      "",
      path,
    );

  afterEach(() => window.history.replaceState(null, "", "/"));

  it("keeps the earlier selection, adds only new audio, and starts nothing", async () => {
    sessionStorage.setItem(
      "batch-audio-sources:13:1",
      JSON.stringify([audio(41, "朝")]),
    );
    arrive(13, [audio(41, "朝"), audio(42, "昼")]);
    renderFromHistory();
    expect(await screen.findByText("昼.mp3")).toBeInTheDocument();
    expect(names()).toEqual(["朝.mp3", "昼.mp3"]);
    expect(starts()).toHaveLength(0);
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it("does not add removed audio again after a reload", async () => {
    arrive(13, [audio(41, "朝"), audio(42, "昼")]);
    const first = renderFromHistory();
    fireEvent.click(
      await screen.findByRole("button", { name: "昼.mp3を一覧から外す" }),
    );
    first.unmount();
    renderFromHistory();
    expect(await screen.findByText("朝.mp3")).toBeInTheDocument();
    expect(names()).toEqual(["朝.mp3"]);
  });

  it("ignores audio handed over from another organization", async () => {
    arrive(14, [audio(41, "朝")]);
    renderFromHistory();
    expect(await startButton()).toBeDisabled();
    expect(screen.queryByText("朝.mp3")).not.toBeInTheDocument();
  });

  it("lists every file over the count limit and blocks the start until one is removed", async () => {
    arrive(13, [audio(41, "朝"), audio(42, "昼"), audio(43, "夕"), audio(44, "夜")]);
    renderFromHistory();
    expect(await screen.findByText("夜.mp3")).toBeInTheDocument();
    expect(names()).toHaveLength(4);
    expect(await startButton()).toBeDisabled();
    expect(
      screen.getByText("一度に処理できる音声は 3 件までです。"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "夜.mp3を一覧から外す" }));
    expect(await startButton()).toBeEnabled();
  });

  it("keeps a file over the size limit and names it until it is removed", async () => {
    arrive(13, [
      audio(41, "朝"),
      { ...audio(42, "長時間"), file_size: 101 * 1024 * 1024 },
    ]);
    renderFromHistory();
    expect(
      await screen.findByText(/「長時間.mp3」を一覧から外して/),
    ).toBeInTheDocument();
    expect(await startButton()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "長時間.mp3を一覧から外す" }));
    expect(await startButton()).toBeEnabled();
  });
});

it("素材の命名は、組織の設定を変更できる利用者にだけ出す", async () => {
  naming = { naming_examples: ["駅名_放送種別"], can_manage: false };
  const { unmount } = renderPage();
  await screen.findByRole("heading", { name: "1. 音声を選ぶ" });
  expect(screen.queryByRole("heading", { name: "素材の命名" })).toBeNull();
  unmount();

  naming.can_manage = true;
  renderPage();
  await screen.findByRole("heading", { name: "素材の命名" });
  expect(screen.getByRole("textbox", { name: "希望する名前 1" })).toHaveValue(
    "駅名_放送種別",
  );
});

describe("素材の命名を編集中に、別のタブから戻って設定を取り直したとき", () => {
  const input = () => screen.getByRole("textbox", { name: "希望する名前 1" });
  const preferenceLoads = () =>
    vi
      .mocked(apiRequest)
      .mock.calls.filter(([url]) => url.endsWith("/audio_preferences")).length;
  async function editAndReturn(beforeReturn: () => void) {
    naming = { naming_examples: ["駅名_放送種別"], can_manage: true };
    renderPage();
    await screen.findByRole("heading", { name: "素材の命名" });
    fireEvent.change(input(), { target: { value: "編集中の形式" } });
    beforeReturn();
    const loads = preferenceLoads();
    fireEvent(window, new Event("visibilitychange"));
    await waitFor(() => expect(preferenceLoads()).toBe(loads + 1));
    // 応答が画面に反映されるのを待つ。
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  }

  it("ほかの管理者が設定を変えていても、入力を残す", async () => {
    await editAndReturn(() => {
      naming.naming_examples = ["ほかの管理者の形式"];
    });
    expect(input()).toHaveValue("編集中の形式");
  });

  it("取り直しに失敗しても、画面と入力を残す", async () => {
    const reply = vi.mocked(apiRequest).getMockImplementation()!;
    await editAndReturn(() =>
      vi
        .mocked(apiRequest)
        .mockImplementation((url, init) =>
          url.endsWith("/audio_preferences")
            ? Promise.reject(new Error("通信に失敗しました。"))
            : reply(url, init),
        ),
    );
    expect(input()).toHaveValue("編集中の形式");
  });
});
