import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { apiRequest } from "../../api/client";
import { ProviderQuotaPage } from "./ProviderQuotaPage";

vi.mock("../../api/client");

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ProviderQuotaPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("shows usage, limits, and the waiting reason per provider without any editable cost setting", async () => {
  vi.mocked(apiRequest).mockImplementation((path) => {
    expect(path).toBe("/api/v1/system_admin/ai_provider_quota");
    return Promise.resolve({
      data: {
        observed_at: "2026-12-15T01:00:00Z",
        refreshed_at: "2026-12-15T01:00:00Z",
        stale: false,
        pools: [
          {
            provider: "gemini",
            quota_unit: "devkit",
            model: "gemini-transcribe-1",
            limits: { rpm: 30, tpm: 100000, rpd: 300 },
            usage: {
              minute_requests: 2,
              minute_tokens: 4000,
              day_requests: 300,
              day_tokens: 9000,
              active: 0,
            },
            day: "2026-12-14",
            day_resets_at: "2026-12-15T08:00:00Z",
            waiting_reason: "rpd",
            available_at: "2026-12-15T08:00:00Z",
            model_pool: "transcription",
          },
          {
            provider: "gemini",
            quota_unit: "devkit",
            model: "gemini-3.5-flash-lite",
            limits: { rpm: 15, tpm: 250000, rpd: 500 },
            usage: {
              minute_requests: 1,
              minute_tokens: 900,
              day_requests: 12,
              day_tokens: 9000,
              active: 0,
            },
            day: "2026-12-14",
            day_resets_at: "2026-12-15T08:00:00Z",
            waiting_reason: "unavailable",
            available_at: "2026-12-15T01:01:00Z",
            model_pool: "text",
          },
        ],
        workers_ai_neurons: {
          limit: 10000,
          used: 42,
          resets_at: "2026-12-16T00:00:00Z",
        },
      },
    });
  });
  renderPage();
  expect(await screen.findByText("gemini-transcribe-1")).toBeTruthy();
  expect(screen.getByText("300 / 300")).toBeTruthy();
  expect(screen.getByText("1日のリクエスト数（RPD）")).toBeTruthy();
  // モデルごとの用途と、503 による休止
  const resting = screen.getByText("gemini-3.5-flash-lite").closest("tr")!;
  expect(resting.textContent).toContain("文章補正・素材命名");
  expect(resting.textContent).toContain("休止中");
  expect(resting.textContent).toContain("提供元の一時的な障害（503）のため休止中");
  expect(screen.getByText("gemini-transcribe-1").closest("tr")!.textContent).toContain(
    "文字起こし",
  );
  expect(screen.getByText(/42 \/ 10,000/)).toBeTruthy();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(screen.queryByText(/USD|費用/)).toBeNull();
});

it("says when the worker has not reported yet", async () => {
  vi.mocked(apiRequest).mockResolvedValue({
    data: {
      observed_at: null,
      refreshed_at: null,
      stale: true,
      pools: [],
      workers_ai_neurons: null,
    },
  });
  renderPage();
  expect(await screen.findByText(/まだGatewayの報告がありません/)).toBeTruthy();
});
