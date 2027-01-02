import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { apiRequest } from "../../api/client";
import { AiJobDetailPage } from "./AiJobDetailPage";

vi.mock("../../api/client", async (original) => ({
  ...(await original<typeof import("../../api/client")>()),
  apiRequest: vi.fn(),
}));

const conditions = {
  requested: {
    source: "recorded",
    settings_given: true,
    processing_mode: "batch",
    destination_id: null,
    settings: {
      scope: "full",
      mode: "server",
      model: "auto",
      naming_only: false,
      folder_mode: "ai",
      keep_names: true,
      routing: false,
    },
  },
  system: {
    recorded: true,
    policy: { name: "標準", cloud_correction: true, auto_tagging: false },
    transcription: "cloud",
    transcription_provider: "gemini",
    text_correction: true,
    proper_noun_correction: true,
    auto_tagging: false,
    audio_split: null,
    split_limits: null,
    batch_request: null,
    refund_on_failure: null,
  },
  executed: {
    transcription_methods: ["gemini"],
    transcription_models: ["gemini-transcribe-1"],
    text_models: [],
    decision_models: [],
  },
};
const job = {
  id: 7,
  outcome: "failed",
  processing_mode: "batch",
  submission_id: "s-7",
  organization: { id: 1, name: "検証組織" },
  user: { id: 2, name: "田中", email: "t@example.com" },
  source: { id: 3, name: "会議.wav", deleted: false },
  started_at: "2026-12-20T01:00:00Z",
  finished_at: null,
  segment_count: 0,
  output_folder: null,
  conditions,
  stages: [
    { key: "transcription", status: "succeeded" },
    { key: "text_correction", status: "failed", reason: "review_timeout" },
    { key: "naming", status: "not_applicable", reason: "disabled_by_user" },
    {
      key: "apply",
      status: "blocked",
      reason: "previous_stage",
      blocked_by: "text_correction",
    },
  ],
  audio: { source_duration_ms: 60_000 },
  materials: { total: 0, naming_only: false, data: [] },
  batches: [],
  events: [],
  event_count: 0,
  requests: [],
};

beforeEach(() => vi.mocked(apiRequest).mockReset());

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/system-admin/ai-jobs/7"]}>
        <Routes>
          <Route path="/system-admin/ai-jobs/:jobId" element={<AiJobDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function condition(label: string) {
  const table = within(
    await screen.findByRole("region", { name: "開始時の条件" }),
  ).getByRole("table");
  const row = within(table).getByRole("rowheader", { name: label }).closest("tr")!;
  return within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
}

it("separates what the user asked for, the settings at the time, and what happened", async () => {
  vi.mocked(apiRequest).mockResolvedValue({ data: job });
  renderPage();
  expect((await condition("内容に合わせた名前の変更"))[0]).toBe("変更しない");
  const correction = await condition("文章補正");
  expect(correction.slice(0, 2)).toEqual(["行う", "有効"]);
  expect(correction[2]).toContain("失敗");
  expect((await condition("自動タグ付け")).slice(0, 2)).toEqual([
    "利用者は選べない項目",
    "無効",
  ]);
  expect((await condition("文字起こしの方法・モデル"))[2]).toBe("gemini-transcribe-1");
  // 終了時刻が無い失敗を、いま終わったように見せない。
  expect(screen.getByText("終了").nextElementSibling).toHaveTextContent("未記録");
});

it("does not call naming a success when no name was obtained", async () => {
  vi.mocked(apiRequest).mockResolvedValue({
    data: {
      ...job,
      conditions: {
        ...conditions,
        requested: {
          ...conditions.requested,
          settings: { ...conditions.requested.settings, keep_names: false },
        },
      },
      stages: [
        {
          key: "naming",
          status: "no_result",
          reason: "no_title",
          counts: { name_targets: 2, names_proposed: 0, folder_name: "no_title" },
        },
      ],
    },
  });
  renderPage();
  const [requested, , result] = await condition("内容に合わせた名前の変更");
  expect(requested).toBe("変更する");
  expect(result).toBe("結果なし使える名前の案が得られず、名前を付けられませんでした");
  expect(screen.getByText(/案があった対象 0・フォルダ 案なし/)).toBeVisible();
});

it("shows missing conditions as unrecorded instead of today's defaults", async () => {
  vi.mocked(apiRequest).mockResolvedValue({
    data: {
      ...job,
      conditions: {
        ...conditions,
        requested: { source: "none", settings_given: null, settings: null },
        system: {
          ...conditions.system,
          recorded: false,
          policy: null,
          transcription: null,
          transcription_provider: null,
          text_correction: null,
          proper_noun_correction: null,
          auto_tagging: null,
        },
      },
    },
  });
  renderPage();
  for (const label of ["保存形式", "フォルダの作成", "内容に合わせた名前の変更"])
    expect((await condition(label))[0]).toBe("未記録");
  expect((await condition("文章補正")).slice(0, 2)).toEqual(["未記録", "未記録"]);
});

it("loads the transcripts only on request", async () => {
  vi.mocked(apiRequest).mockImplementation((path) =>
    Promise.resolve(
      String(path).includes("/transcripts")
        ? {
            data: [
              {
                id: 1,
                position: 1,
                start_ms: 0,
                end_ms: 1000,
                assigned: "きしゃ",
                text_model: "汽車",
                corrected: "汽車",
                changes: [{ start_ms: 0, before: "きしゃ", after: "汽車" }],
                delivered: [{ id: 1, start_ms: 0, text: "汽車です", edited: true }],
              },
              {
                id: 2,
                position: 2,
                start_ms: 1000,
                end_ms: 2000,
                transcript_missing: true,
                assigned: "",
                changes: [],
                delivered: [],
              },
            ],
            unassigned: {
              word_count: 1,
              unplaced_count: 0,
              limit: 200,
              words: [{ text: "えっと", bound_start_ms: 0, bound_end_ms: 500 }],
              unplaced: [],
            },
            meta: { current_page: 1, per_page: 20, total_count: 1, total_pages: 1 },
          }
        : { data: job },
    ),
  );
  renderPage();
  const button = await screen.findByRole("button", { name: "文字起こしを表示" });
  expect(apiRequest).toHaveBeenCalledTimes(1);
  await userEvent.click(button);
  expect(await screen.findByText("前の段階と同じです")).toBeVisible();
  expect(screen.getByText(/人が編集した文を含む/)).toBeVisible();
  expect(screen.getByText(/割り当てられなかった認識結果（1語）/)).toBeVisible();
  // 文字起こしの欠けた素材を、発話が無かったものとして示さない。
  expect(
    screen.getByText("文字起こしがありません（無音ではありません）"),
  ).toBeVisible();
  expect(screen.queryByText("発話なし（空の結果）")).toBeNull();
});

it("shows what the Gateway worked out itself apart from the requests to external AI", async () => {
  const event = (id: number, computation: object) => ({
    id,
    event: "computation",
    operation: "collection_review",
    created_at: "2027-01-02T01:00:00Z",
    details: { stage: "station_names", computation },
  });
  const events = [
    event(1, {
      name: "station_correction",
      runtime: "durable_object",
      outcome: "succeeded",
      elapsed_ms: 340,
      model_wait_ms: 2100,
      attempts: 2,
      request_bytes: 2048,
      result: { names: 40, replaced: 5 },
      failures: [{ at: "2027-01-02T01:00:00Z", code: "object_reset", message: "" }],
    }),
    event(2, { name: "route_hints", outcome: "stopped" }),
  ];
  vi.mocked(apiRequest).mockResolvedValue({ data: { ...job, events, event_count: 2 } });
  renderPage();

  const section = await screen.findByRole("region", { name: "Gateway内の計算" });
  expect(section).toHaveTextContent("外部AIへのリクエストには含みません");
  const [correction, hints] = within(section).getAllByRole("listitem");
  expect(correction).toHaveTextContent("駅・停留所の補正（候補検索・経路探索） 成功");
  expect(correction).toHaveTextContent(
    "処理時間 0.3秒・ほかに外部AIの回答待ち 2.1秒・調べた固有名詞 40・置き換え 5・入力 2.0 KB・Durable Object",
  );
  expect(correction).toHaveTextContent("1回目の失敗");
  expect(correction).toHaveTextContent("2回目で完了しました");
  expect(hints).toHaveTextContent("外部AIの回答がなく中断");
  expect(
    screen.getByRole("region", { name: "関連するAIリクエスト" }),
  ).toHaveTextContent("外部AIへのリクエストの記録はありません");
});

it("has no section for computations where none are recorded", async () => {
  vi.mocked(apiRequest).mockResolvedValue({ data: job });
  renderPage();
  await screen.findByRole("region", { name: "関連するAIリクエスト" });
  expect(screen.queryByRole("region", { name: "Gateway内の計算" })).toBeNull();
});
