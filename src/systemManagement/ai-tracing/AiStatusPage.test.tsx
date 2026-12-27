import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { apiRequest } from "../../api/client";
import { AiStatusPage } from "./AiStatusPage";

vi.mock("../../api/client");

const activeJobs = "/api/v1/system_admin/ai_processing_jobs?outcome=active&sort=oldest";
const noJobs = {
  data: [],
  meta: { current_page: 1, per_page: 25, total_count: 0, total_pages: 0 },
};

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

function renderPage(path = "/system-admin/ai-status") {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <AiStatusPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("shows running jobs, quota meters, and only in-progress lanes, leaving finished work to the history", async () => {
  vi.mocked(apiRequest).mockImplementation((path) => {
    if (path === activeJobs)
      return Promise.resolve({
        data: [
          {
            id: 8,
            outcome: "processing",
            processing_mode: "batch",
            submission_id: "s1",
            organization: { id: 9, name: "検証組織" },
            user: { id: 3, name: "田中", email: "t@example.com" },
            source: { id: 4, name: "会議.wav", deleted: false },
            started_at: "2026-12-16T00:00:00Z",
            segment_count: 2,
          },
        ],
        meta: { current_page: 1, per_page: 25, total_count: 1, total_pages: 1 },
      });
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
  const kanban = screen.getByRole("group", { name: "文章補正のステータス" });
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
    "/system-admin/ai-jobs/3",
  );

  // 終わったものは出さず、文字起こし中など補正より前のジョブは一覧に出す。
  expect(screen.queryByRole("link", { name: "#5" })).toBeNull();
  expect(await screen.findByText("会議.wav")).toBeVisible();
});

it("cancels a quota wait from its card and reloads the board", async () => {
  const calls: string[] = [];
  vi.mocked(apiRequest).mockImplementation((path, options) => {
    calls.push(`${options?.method ?? "GET"} ${path}`);
    if (path === activeJobs) return Promise.resolve(noJobs);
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
