import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { apiRequest } from "../../api/client";
import { CollectionBoardPage } from "./CollectionBoardPage";

vi.mock("../../api/client");

const quota = {
  estimated_pending_input_tokens: 30,
  reported: {
    observed_at: "2026-12-16T01:00:00Z",
    stale: false,
    pools: [
      {
        model: "flash",
        limits: { rpm: 10, rpd: 200 },
        usage: { minute_requests: 10, day_requests: 98 },
        waiting_reason: "rpm",
        available_at: "2026-12-16T01:01:00Z",
        model_pool: "text",
      },
      {
        model: "flash-35",
        limits: { rpm: 15 },
        usage: { minute_requests: 1 },
        waiting_reason: "unavailable",
        available_at: "2026-12-16T01:01:00Z",
        model_pool: "text",
      },
    ],
  },
};

const card = (id: number, lane: string, extra = {}) => ({
  lane,
  audio_job_id: id,
  state: "waiting",
  error_code: null,
  retry_count: 0,
  next_attempt_at: null,
  updated_at: "2026-12-16T01:00:00Z",
  organization_id: 9,
  organization_name: "検証組織",
  submission_id: "00000000-0000-0000-0000-000000000001",
  segment_count: 2,
  estimated_input_tokens: 30,
  decision: null,
  actual_tokens: null,
  ...extra,
});

function renderPage(path = "/system-admin/ai-collection-board") {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <CollectionBoardPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("shows quota meters, only in-progress lanes as a kanban, and finished work in a filterable table", async () => {
  vi.mocked(apiRequest).mockImplementation((path) => {
    expect(path).toBe("/api/v1/system_admin/ai_collection_board?view=files");
    return Promise.resolve({
      data: {
        view: "files",
        generated_at: "2026-12-16T01:00:00Z",
        quota,
        lanes: {
          queued: [card(1, "queued")],
          quota_wait: [
            card(2, "quota_wait", {
              error_code: "quota_waiting",
              next_attempt_at: "2026-12-16T01:05:00Z",
            }),
          ],
          retry_wait: [],
          processing: [
            card(3, "processing", {
              state: "running",
              decision: {
                decision_id: "d1",
                reason: "window",
                waited_ms: 5000,
                review_count: 2,
                dispatched_at: "2026-12-16T01:00:00Z",
              },
              actual_tokens: { input: 900, output: 400, requests: 1 },
            }),
          ],
          applying: [],
          succeeded: [
            card(4, "succeeded", {
              state: "succeeded",
              updated_at: "2026-12-16T00:50:00Z",
            }),
          ],
          failed: [
            card(5, "failed", {
              state: "failed",
              error_code: "review_prerequisite_failed",
              organization_id: 10,
              organization_name: "別組織",
              updated_at: "2026-12-16T00:55:00Z",
            }),
          ],
        },
      },
    });
  });
  renderPage();
  // 利用枠はバーで表示（推定と実績を区別）。
  const meter = await screen.findByRole("meter", { name: "flash 1分のリクエスト" });
  expect(meter).toHaveAttribute("aria-valuenow", "10");
  expect(meter).toHaveAttribute("aria-valuemax", "10");
  expect(meter).toHaveAttribute("data-level", "danger");
  expect(screen.getByText(/待機中: 1分のリクエスト数/)).toBeVisible();
  expect(screen.getByText(/待機中: 提供元の障害（503）で休止/)).toBeVisible();
  expect(screen.getAllByText("文章補正・命名")).toHaveLength(2);
  expect(screen.getByText("送信待ちの入力（推定）")).toBeVisible();

  // カンバンは進行中の5列だけ。完了・失敗の列は無い。
  const kanban = screen.getByRole("group", { name: "進行中のステータス" });
  const lanes = within(kanban).getAllByRole("region");
  expect(lanes.map((lane) => lane.getAttribute("aria-label"))).toEqual([
    "集約待ち",
    "利用枠待ち",
    "再試行待ち",
    "処理中",
    "反映中",
  ]);
  const empty = within(kanban).getByRole("region", { name: "再試行待ち" });
  expect(empty).toHaveAttribute("data-empty", "true");
  expect(within(empty).getByText("なし")).toBeVisible();
  // 件数で列の扱いを変えない（空の列も同じクラス・同じ構造）。
  expect(lanes.every((lane) => lane.className === "board-lane")).toBe(true);
  const quotaLane = within(kanban).getByRole("region", { name: "利用枠待ち" });
  expect(within(quotaLane).getByText("利用枠待ち", { selector: "dd" })).toBeVisible();
  const processing = within(kanban).getByRole("region", { name: "処理中" });
  // カードは短い表記で、正式な理由は title に出す。
  const sent = within(processing).getByTitle("最大待機時間に達した・最古の待機 5.0秒");
  expect(sent).toHaveTextContent("待機上限");
  expect(within(processing).getByText("2 件")).toBeVisible();
  expect(within(processing).getByText("900 / 400")).toBeVisible();
  expect(within(processing).getByRole("link", { name: "#3" })).toHaveAttribute(
    "href",
    "/system-admin/ai-audit-logs?audio_job_id=3",
  );

  // 履歴は新しい順の表で、結果・組織・理由で絞り込める。
  const history = screen.getByRole("table");
  const rows = () => within(history).getAllByRole("row").slice(1);
  expect(rows().map((row) => within(row).getAllByRole("cell")[2].textContent)).toEqual([
    "#5",
    "#4",
  ]);
  const filters = screen.getByRole("group", { name: "履歴の絞り込み" });
  await userEvent.selectOptions(within(filters).getByLabelText("結果"), "succeeded");
  expect(rows().map((row) => within(row).getAllByRole("cell")[2].textContent)).toEqual([
    "#4",
  ]);
  await userEvent.selectOptions(within(filters).getByLabelText("結果"), "");
  await userEvent.selectOptions(
    within(filters).getByLabelText("理由"),
    "review_prerequisite_failed",
  );
  expect(rows()).toHaveLength(1);
  expect(within(rows()[0]).getByText("文字起こし・要約が失敗")).toBeVisible();
  expect(within(filters).getByRole("status")).toHaveTextContent("1 / 2 件");
});

it("shows skipped reviews apart from failures, with the recorded reason", async () => {
  const skip = { state: "skipped", segment_count: 0 };
  vi.mocked(apiRequest).mockResolvedValue({
    data: {
      view: "files",
      generated_at: "2026-12-16T01:00:00Z",
      quota,
      lanes: {
        succeeded: [card(1, "succeeded", { state: "succeeded" })],
        failed: [
          card(2, "failed", { state: "failed", error_code: "review_timeout" }),
          card(3, "failed", { state: "failed", error_code: "review_cancelled" }),
          // 更新前の Rails は、スキップを失敗の列に入れて返す。
          card(4, "failed", { ...skip, error_code: "review_no_segments" }),
        ],
        skipped: [
          card(5, "skipped", { ...skip, error_code: "review_no_segments" }),
          card(6, "skipped", skip),
        ],
      },
    },
  });
  renderPage();

  expect(
    await screen.findByRole("heading", { name: "完了・失敗・スキップの履歴" }),
  ).toBeVisible();
  expect(
    screen.getByText("直近の完了・失敗・スキップ（それぞれ上限 30 件）"),
  ).toBeVisible();
  const history = screen.getByRole("table");
  const cells = (id: number) =>
    within(
      within(history)
        .getByRole("link", { name: `#${id}` })
        .closest("tr")!,
    ).getAllByRole("cell");
  for (const id of [4, 5, 6]) {
    const badge = within(cells(id)[1]).getByText("スキップ");
    expect(badge).toHaveClass("status-badge", { exact: true });
  }
  expect(cells(5)[6]).toHaveTextContent("補正対象の素材が0件");
  // 理由が記録されていなければ、区間が0件でも推測しない。
  expect(cells(6)[6]).toHaveTextContent("—");
  expect(within(cells(2)[1]).getByText("失敗")).toHaveClass("board-badge-failed");
  expect(within(cells(3)[1]).getByText("取り消し")).not.toHaveClass(
    "board-badge-failed",
  );

  const filters = screen.getByRole("group", { name: "履歴の絞り込み" });
  const status = within(filters).getByRole("status");
  const links = () =>
    within(history)
      .getAllByRole("link")
      .map((link) => link.textContent);
  expect(status).toHaveTextContent(
    "6 / 6 件（完了 1・失敗 1・取り消し 1・スキップ 3）",
  );
  await userEvent.selectOptions(within(filters).getByLabelText("結果"), "スキップ");
  expect(links()).toEqual(["#4", "#5", "#6"]);
  expect(status).toHaveTextContent("3 / 6 件（スキップ 3）");
  await userEvent.selectOptions(within(filters).getByLabelText("結果"), "失敗");
  expect(links()).toEqual(["#2", "#3"]);
  await userEvent.selectOptions(within(filters).getByLabelText("結果"), "");
  await userEvent.selectOptions(
    within(filters).getByLabelText("理由"),
    "補正対象の素材が0件",
  );
  expect(links()).toEqual(["#4", "#5"]);
});

it("switches to requests, showing how many uploads one request combined", async () => {
  vi.mocked(apiRequest).mockImplementation((path) =>
    Promise.resolve(
      String(path).includes("view=requests")
        ? {
            data: {
              view: "requests",
              generated_at: "2026-12-16T01:00:00Z",
              quota,
              requests: [
                {
                  decision_id: "d2",
                  dispatched_at: "2026-12-16T01:00:00Z",
                  reason: "capacity",
                  waited_ms: 1200,
                  organization_id: 9,
                  review_count: 2,
                  submission_count: 2,
                  segment_count: 4,
                  estimated_input_tokens: 1000,
                  actual_tokens: { input: 1100, output: 600 },
                  gateway_request_ids: ["g2"],
                  reviews: [
                    { audio_job_id: 5, saved: true, state: "succeeded" },
                    { audio_job_id: 6, saved: false, state: "waiting" },
                  ],
                },
              ],
            },
          }
        : {
            data: {
              view: "files",
              generated_at: "2026-12-16T01:00:00Z",
              quota,
              lanes: {},
            },
          },
    ),
  );
  renderPage();
  await userEvent.click(await screen.findByRole("button", { name: "リクエスト単位" }));
  const row = (await screen.findByText("容量に達した")).closest("tr")!;
  expect(within(row).getByText("1,100 / 600")).toBeInTheDocument();
  expect(
    within(row)
      .getByText(/保存済み/)
      .closest("li"),
  ).toHaveTextContent("#5 保存済み");
  expect(
    within(row)
      .getByText(/未保存/)
      .closest("li"),
  ).toHaveTextContent("#6 未保存");
  expect(vi.mocked(apiRequest)).toHaveBeenLastCalledWith(
    "/api/v1/system_admin/ai_collection_board?view=requests",
  );
});

it("cancels a quota wait from its card and reloads the board", async () => {
  const calls: string[] = [];
  vi.mocked(apiRequest).mockImplementation((path, options) => {
    calls.push(`${options?.method ?? "GET"} ${path}`);
    if (options?.method === "POST") return Promise.resolve({ data: {} });
    return Promise.resolve({
      data: {
        view: "files",
        generated_at: "2026-12-16T01:00:00Z",
        quota,
        lanes: {
          quota_wait: [
            card(2, "quota_wait", {
              error_code: "quota_waiting",
              next_attempt_at: "2026-12-17T00:00:00Z",
            }),
          ],
          retry_wait: [
            card(6, "retry_wait", {
              error_code: "retry_scheduled",
              next_attempt_at: "2026-12-16T01:01:00Z",
            }),
          ],
        },
        finished: [],
      },
    });
  });
  renderPage();

  const button = await screen.findByRole("button", { name: "待機を取り消す" });
  // 再試行待ちのカードには出さない。
  expect(screen.getAllByRole("button", { name: "待機を取り消す" })).toHaveLength(1);
  await userEvent.click(button);
  await vi.waitFor(() =>
    expect(calls).toContain(
      "POST /api/v1/system_admin/ai_collection_board/jobs/2/cancel_quota_wait",
    ),
  );
  await vi.waitFor(() =>
    expect(calls.filter((call) => call.startsWith("GET")).length).toBeGreaterThan(1),
  );
});
