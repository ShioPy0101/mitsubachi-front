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

it("shows each file in the lane of its existing state, with the send decision and audit link", async () => {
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
        },
      },
    });
  });
  renderPage();
  const quotaLane = await screen.findByRole("region", { name: "利用枠待ち" });
  expect(within(quotaLane).getByText(/音声ジョブ 2/)).toBeInTheDocument();
  expect(
    within(quotaLane).getByText("利用枠待ち", { selector: "dd" }),
  ).toBeInTheDocument();
  const processing = screen.getByRole("region", { name: "処理中" });
  expect(
    within(processing).getByText(/最大待機時間に達した・待機5.0秒・2件/),
  ).toBeInTheDocument();
  expect(within(processing).getByText(/入力 900 \/ 出力 400/)).toBeInTheDocument();
  expect(within(processing).getByRole("link", { name: "監査ログ" })).toHaveAttribute(
    "href",
    "/system-admin/ai-audit-logs?audio_job_id=3",
  );
  expect(screen.getByText(/送信待ちの推定入力: 30 トークン/)).toBeInTheDocument();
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
  expect(within(row).getByText(/5：保存済み/)).toBeInTheDocument();
  expect(within(row).getByText(/6：未保存/)).toBeInTheDocument();
  expect(vi.mocked(apiRequest)).toHaveBeenLastCalledWith(
    "/api/v1/system_admin/ai_collection_board?view=requests",
  );
});
