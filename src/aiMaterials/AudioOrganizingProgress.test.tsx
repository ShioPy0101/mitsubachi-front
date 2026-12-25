import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ToastProvider";
import { AudioOrganizingProgress } from "./AudioOrganizingProgress";
import type { AudioJob } from "./audioJobs";
import type { useAudioOrganizing } from "./useAudioOrganizing";

vi.mock("./AudioTranscriptionTimeline", () => ({
  AudioTranscriptionTimeline: () => null,
}));

type Controller = ReturnType<typeof useAudioOrganizing>;

const job = (id: number, extra: Partial<AudioJob> = {}): AudioJob => ({
  id,
  source_id: 1000 + id,
  source_name: `音声${String(id).padStart(2, "0")}.wav`,
  state: "completed",
  error_code: null,
  output_folder_id: 500 + id,
  processing_options: { transcription: "cloud", gemini: true },
  generated_count: 4,
  transcribed_count: 2,
  naming_count: 0,
  analysis_running: true,
  ...extra,
});

const done = (id: number) =>
  job(id, {
    transcribed_count: 4,
    naming_count: 4,
    analysis_running: false,
    collection_review: { state: "succeeded", error_code: null },
  });

function controller(jobs: AudioJob[]): Controller {
  return {
    jobs,
    pendingItems: [],
    detecting: undefined,
    visibility: "expanded",
    setVisibility: vi.fn(),
    dismissInactive: vi.fn(),
    localFailures: {},
    retry: vi.fn(),
    busy: false,
    actor: 1,
    activeSegment: undefined,
    actualModes: {},
    options: { transcription: "cloud", gemini: true },
    interruptibleIds: [],
    activeBrowserJobId: undefined,
    unmanagedBrowserIds: [],
    transition: vi.fn(),
    changingRun: false,
  } as unknown as Controller;
}

function view(jobs: AudioJob[]) {
  return (
    <MemoryRouter>
      <AudioOrganizingProgress
        organizationId={9}
        capability="available"
        uploads={[]}
        onDismissInactiveUploads={() => {}}
        controller={controller(jobs)}
      />
    </MemoryRouter>
  );
}

// 30件: 処理中 20、利用枠待ち 4、失敗 2、完了 4（API の並びは新しい順）。
function many() {
  const jobs: AudioJob[] = [];
  for (let id = 1; id <= 30; id++) {
    if (id <= 4) jobs.push(done(id));
    else if (id <= 6)
      jobs.push(
        job(id, {
          state: "failed",
          analysis_running: false,
          failure: { stage: "transcription", code: "provider_error", retryable: true },
        }),
      );
    else if (id <= 10)
      jobs.push(
        job(id, {
          quota_wait: { stages: ["transcription"], resumes_at: "2026-12-16T12:00:00Z" },
        }),
      );
    else jobs.push(job(id));
  }
  return jobs.reverse();
}

const names = (list: HTMLElement) =>
  within(list)
    .getAllByRole("listitem")
    .map((item) => item.querySelector(".upload-progress-name")?.textContent);

it("summarizes many files, keeps them in a bounded list and folds the finished ones", () => {
  render(view(many()));
  const panel = screen.getByRole("region", { name: "AI素材整理の進捗" });
  expect(within(panel).getByText("4 / 30 件完了")).toBeVisible();
  expect(within(panel).getByText("処理中 20・利用枠待ち 4・失敗 2")).toBeVisible();
  const list = within(panel).getByRole("list", { name: "処理中・要対応のファイル" });
  expect(list).toHaveClass("upload-progress-list");
  // 登録順（ID順）。完了は既定で折りたたむ。
  expect(names(list)).toEqual(
    Array.from({ length: 26 }, (_, i) => `音声${String(i + 5).padStart(2, "0")}.wav`),
  );
  expect(within(panel).queryByRole("list", { name: "完了したファイル" })).toBeNull();
  fireEvent.click(within(panel).getByRole("button", { name: "完了 4 件を表示" }));
  expect(names(within(panel).getByRole("list", { name: "完了したファイル" }))).toEqual([
    "音声01.wav",
    "音声02.wav",
    "音声03.wav",
    "音声04.wav",
  ]);
  // 各行は名前・状態・工程・補足の固定の枠を持つ（空でも補足行を出す）。
  const row = within(list).getAllByRole("listitem")[0];
  expect(row.querySelector(".upload-progress-status")?.textContent).toBe("失敗");
  expect(row.querySelector(".upload-progress-note")?.textContent).toMatch(
    /に失敗しました/,
  );
  const running = within(list).getAllByRole("listitem")[10];
  expect(running.querySelector(".upload-progress-step")?.textContent).toBe(
    "3/4 文字起こし",
  );
  expect(running.querySelector(".upload-progress-note")?.textContent).toBe(
    "自動命名 0 / 4 件",
  );
  // 失敗は詳細で本文と工程を確認でき、再試行できる。
  expect(within(row).getByRole("button", { name: "文字起こしを再試行" })).toBeEnabled();
  fireEvent.click(within(row).getByRole("button", { name: "音声05.wavの詳細を表示" }));
  expect(within(row).getByRole("alert")).toBeVisible();
  expect(within(row).getByRole("list", { name: "処理工程" })).toBeVisible();
});

it("keeps the list, its scroll position, open details and order when polling changes states", () => {
  const first = many();
  const { rerender } = render(view(first));
  const list = screen.getByRole("list", { name: "処理中・要対応のファイル" });
  list.scrollTop = 240;
  const row = within(list).getAllByText("音声20.wav")[0].closest("li")!;
  fireEvent.click(within(row).getByRole("button", { name: "音声20.wavの詳細を表示" }));
  const before = names(list);

  // 次のポーリング: 並びが変わり、状態も進む（文字起こし完了・利用枠待ち解除）。
  const next = many()
    .map((item) =>
      item.id === 20
        ? { ...item, transcribed_count: 4 }
        : item.id === 8
          ? { ...item, quota_wait: null }
          : item,
    )
    .sort((a, b) => (a.id % 7) - (b.id % 7));
  rerender(view(next));

  const after = screen.getByRole("list", { name: "処理中・要対応のファイル" });
  expect(after).toBe(list);
  expect(after.scrollTop).toBe(240);
  expect(names(after)).toEqual(before);
  const same = within(after).getAllByText("音声20.wav")[0].closest("li")!;
  expect(same).toBe(row);
  expect(within(same).getByRole("list", { name: "処理工程" })).toBeVisible();
  expect(same.querySelector(".upload-progress-step")?.textContent).toBe("4/4 自動命名");
});

it.each<[string, AudioJob["collection_review"], string | undefined, string[]]>([
  [
    "文章生成中",
    { state: "running", error_code: null, text_completed: false, station_names: null },
    "4/6 文章補正・内容整理",
    ["完了", "完了", "完了", "処理中", "", ""],
  ],
  [
    "駅名の意思決定中",
    { state: "running", error_code: null, text_completed: true, station_names: null },
    "5/6 固有名詞補正",
    ["完了", "完了", "完了", "完了", "処理中", ""],
  ],
  [
    "駅名がなく反映中",
    {
      state: "applying",
      error_code: null,
      text_completed: true,
      station_names: "skipped",
    },
    "6/6 素材整理・命名反映",
    ["完了", "完了", "完了", "完了", "完了", "処理中"],
  ],
  [
    "駅名がなく完了",
    {
      state: "succeeded",
      error_code: null,
      text_completed: true,
      station_names: "skipped",
    },
    undefined,
    ["完了", "完了", "完了", "完了", "完了", "完了"],
  ],
])("shows the six real stages: %s", (_name, review, current, states) => {
  render(
    view([
      job(1, {
        processing_options: {
          detection: "browser_vad",
          transcription: "cloud",
          gemini: true,
          collection_pipeline: "two_stage",
          proper_noun_correction: true,
        },
        browser_vad_pending: false,
        transcribed_count: 4,
        analysis_running: false,
        collection_review: review,
      }),
    ]),
  );
  const done = screen.queryByRole("button", { name: "完了 1 件を表示" });
  if (done) fireEvent.click(done);
  const steps = within(screen.getByRole("list", { name: "処理工程" })).getAllByRole(
    "listitem",
  );
  const skipped = review?.station_names === "skipped";
  expect(
    steps.map((step) => [
      step.querySelector("span")?.firstChild?.textContent,
      step.querySelector(".audio-step-location")?.textContent,
      step.querySelector(".visually-hidden")?.textContent?.trim(),
    ]),
  ).toEqual(
    [
      ["発話検出", "ブラウザ"],
      ["区間確定", "サーバー"],
      ["文字起こし", "クラウド"],
      ["文章補正・内容整理", "クラウド"],
      ["固有名詞補正", skipped ? "対象なし" : "クラウド"],
      ["素材整理・命名反映", "サーバー"],
    ].map((step, index) => [...step, states[index]]),
  );
  expect(document.querySelector(".upload-progress-step")?.textContent).toBe(
    current ?? "",
  );
});

it("leaves proper noun correction out of the stages when the policy has it off", () => {
  const disabled = (review: AudioJob["collection_review"]) =>
    view([
      job(1, {
        processing_options: {
          detection: "browser_vad",
          transcription: "cloud",
          gemini: true,
          collection_pipeline: "two_stage",
        },
        browser_vad_pending: false,
        transcribed_count: 4,
        analysis_running: false,
        collection_review: review,
      }),
    ]);
  const current = () => document.querySelector(".upload-progress-step")?.textContent;
  const running = { state: "running", error_code: null } as const;
  const { rerender } = render(disabled({ ...running, text_completed: false }));
  expect(screen.queryByText("固有名詞補正")).toBeNull();
  expect(current()).toBe("4/5 文章補正・内容整理");
  rerender(disabled({ ...running, text_completed: true, station_names: "skipped" }));
  expect(current()).toBe("5/5 素材整理・命名反映");
  expect(screen.queryByText(/固有名詞/)).toBeNull();
});

it("links to a finished recording that was organized in place", () => {
  const inPlace = { ...done(1), output_folder_id: null };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <MemoryRouter>
          <AudioOrganizingProgress
            organizationId={13}
            controller={controller([inPlace, job(2, { output_folder_id: null })])}
            capability="available"
            uploads={[]}
            onDismissInactiveUploads={() => {}}
            showFinished
          />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  // 処理中の音声には出さない。
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "元音声を開く" })).toHaveAttribute(
    "href",
    "/organizations/13/drive?audioPreview=1001",
  );
  expect(
    screen.getByRole("button", { name: "保存先フォルダを開く" }),
  ).toBeInTheDocument();
});
