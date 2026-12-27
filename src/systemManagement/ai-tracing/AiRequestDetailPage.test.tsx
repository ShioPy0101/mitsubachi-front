import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { apiRequest } from "../../api/client";
import { ToastProvider } from "../../components/ToastProvider";
import { AiRequestDetailPage } from "./AiRequestDetailPage";

vi.mock("../../api/client", async (original) => ({
  ...(await original<typeof import("../../api/client")>()),
  apiRequest: vi.fn(),
}));

const saved = { available: true, bytes: 10, characters: 10 };
const detail = {
  key: "t54",
  recorded_at: "2026-12-20T01:10:00Z",
  operation: "transcription",
  stage: null,
  provider: "gemini",
  model: "gemini-transcribe-1",
  organization: { id: 1, name: "検証組織" },
  gateway_request_id: "gw-54",
  provider_request_id: null,
  sent_at: null,
  responded_at: null,
  elapsed_ms: null,
  elapsed_basis: null,
  input_tokens: 89971,
  output_tokens: 31965,
  statuses: {
    provider_http: 200,
    provider_state: "incomplete",
    gateway_http: 422,
    gateway_verdict: "unusable",
    failure_code: "provider_incomplete_transcription",
    failure_class: null,
    adoption: "not_saved",
  },
  job_count: 1,
  jobs: [{ id: 7, source_id: 3, source_name: "会議.wav", outcome: "completed" }],
  validation: null,
  content: {
    request: { available: false, reason: "audio_not_stored" },
    raw: saved,
    parsed: { available: false, reason: "refused_by_gateway" },
    text: saved,
  },
  audio: null,
  dispatch: null,
  attempts: [],
  events: [],
};
const contentPath = "/api/v1/system_admin/ai_requests/t54/content/";
const reads = () =>
  vi
    .mocked(apiRequest)
    .mock.calls.map(([path]) => String(path))
    .filter((path) => path.startsWith(contentPath));

beforeEach(() => vi.mocked(apiRequest).mockReset());

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <MemoryRouter initialEntries={["/system-admin/ai-requests/t54"]}>
          <Routes>
            <Route
              path="/system-admin/ai-requests/:requestKey"
              element={<AiRequestDetailPage />}
            />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

it("keeps the six statuses apart when the provider answered 200 but the text was unusable", async () => {
  vi.mocked(apiRequest).mockResolvedValue({ data: detail });
  renderPage();
  const statuses = await screen.findByRole("region", { name: "応答ステータス" });
  const value = (label: string) =>
    within(statuses).getByText(label, { selector: "dt" }).nextElementSibling;
  expect(value("提供元のHTTP")).toHaveTextContent("200");
  expect(value("提供元の応答内の状態")).toHaveTextContent("incomplete");
  expect(value("GatewayのHTTP")).toHaveTextContent("422");
  expect(value("Gatewayの解析・検証")).toHaveTextContent(
    "どの検査で止まったかは記録されていません",
  );
  expect(value("みつばちでの採用・保存")).not.toBeEmptyDOMElement();
  // 応答が使えなくても、再試行でジョブは成功しうる。
  expect(value("ジョブ全体の結果")).toHaveTextContent("会議.wav");
  expect(screen.getByText("89,971 / 31,965")).toBeVisible();
});

it("shows this call's own result when the Gateway made several, and what has expired", async () => {
  vi.mocked(apiRequest).mockResolvedValue({
    data: {
      ...detail,
      key: "p9.0",
      gateway_call: { position: 1, count: 2 },
      statuses: {
        ...detail.statuses,
        provider_state: null,
        provider_state_absent: true,
      },
      content: {
        ...detail.content,
        raw: {
          available: false,
          reason: "expired",
          expired_at: "2026-12-20T00:00:00Z",
        },
        text: { ...saved, expires_at: "2027-01-03T00:00:00Z" },
      },
    },
  });
  renderPage();
  expect(await screen.findByText(/2回のうち1回目/)).toBeVisible();
  expect(screen.getByText("応答に状態の項目がありません")).toBeVisible();
  await userEvent.click(
    screen.getByRole("button", { name: "提供元の生レスポンス（なし）" }),
  );
  expect(screen.getByText(/保存期間を過ぎたため、本文を消去しました/)).toBeVisible();
  expect(reads()).toEqual([]);
  await userEvent.click(screen.getByRole("button", { name: "抽出したテキスト" }));
  expect(screen.getByText(/^保存期限/)).toBeVisible();
});

it("shows what was left out of the answer and what each recording got, without the repeated text", async () => {
  const batch = { audio_job_id: 7, source_id: 3, source_deleted: false, parts: [] };
  vi.mocked(apiRequest).mockResolvedValue({
    data: {
      ...detail,
      content: { ...detail.content, recovery: { available: true } },
      audio: {
        request_ms: 120_000,
        unplaced_count: 0,
        batches: [
          { ...batch, batch_id: 11, source_name: "正常.wav" },
          { ...batch, batch_id: 12, source_name: "異常.wav" },
        ],
      },
      recovery: {
        provider_state: "incomplete",
        pieces_before: 20_500,
        pieces_after: 100,
        repetitions: [
          {
            first_index: 40,
            last_index: 20_439,
            pattern_words: 20,
            repeats: 1020,
            removed_words: 20_400,
            timed_words: 20_400,
            short_words: 20_300,
            reasons: ["short_words", "too_many_words_per_second"],
            provider_start_ms: 61_000,
            provider_end_ms: 81_400,
            batch_ids: [12],
          },
        ],
        batches: [
          { batch_id: 11, words: 40, status: "complete", reasons: [], missing: [] },
          {
            batch_id: 12,
            words: 60,
            status: "partial",
            reasons: ["repetition"],
            missing: [[1_000, 50_000]],
          },
        ],
      },
    },
  });
  renderPage();
  const section = await screen.findByRole("region", { name: "応答の部分採用" });
  expect(section).toHaveTextContent(
    "20語の並びが1,020回続いたうち、20,400語を除きました",
  );
  expect(section).toHaveTextContent("提供元の時刻 01:01.0 – 01:21.4");
  expect(section).toHaveTextContent("影響した録音：異常.wav");
  const rows = within(section).getAllByRole("row");
  expect(rows[1]).toHaveTextContent(/正常\.wav影響なし40—/);
  expect(rows[2]).toHaveTextContent("使える部分だけを採用（異常反復）");
  expect(rows[2]).toHaveTextContent("00:01.0 – 00:50.0");
  // 反復した文は、開いたときだけ読む（閲覧の記録が残る）。
  expect(reads()).toEqual([]);
  expect(screen.getByRole("button", { name: "除いた異常反復" })).toBeVisible();
});

it("does not claim a partial answer for one that was used whole", async () => {
  vi.mocked(apiRequest).mockResolvedValue({ data: detail });
  renderPage();
  await userEvent.click(
    await screen.findByRole("button", { name: "除いた異常反復（なし）" }),
  );
  expect(screen.getByText(/検出しなかったか、検出を始める前/)).toBeVisible();
  expect(screen.queryByRole("region", { name: "応答の部分採用" })).toBeNull();
});

it("reads a body only when opened, and never passes a converted result off as the raw one", async () => {
  vi.mocked(apiRequest).mockImplementation((path) =>
    Promise.resolve(
      String(path).startsWith(contentPath)
        ? {
            data: {
              available: true,
              format: "text",
              content: "はい。はい。はい。",
              repetition: {
                characters: 9,
                sentence_count: 3,
                distinct_sentence_count: 1,
                repeated: [
                  { text: "はい。", count: 3, characters: 9, share_percent: 100 },
                ],
              },
            },
          }
        : { data: detail },
    ),
  );
  renderPage();
  const parts = await screen.findByRole("group", { name: "表示する内容" });
  expect(reads()).toEqual([]);

  // 未保存のものは、理由を示して取りに行かない。
  for (const button of within(parts).getAllByRole("button", { name: /（なし）/ })) {
    await userEvent.click(button);
  }
  expect(reads()).toEqual([]);

  const [text] = within(parts)
    .getAllByRole("button")
    .filter((button) => /テキスト|文字起こし/.test(button.textContent));
  await userEvent.click(text);
  expect(await screen.findByText("3回・全文の100%")).toBeVisible();
  expect(reads()).toEqual([contentPath + "text"]);
  expect(
    screen.getByRole("link", { name: "テキストをダウンロード" }).getAttribute("href"),
  ).toMatch(/\/ai_requests\/t54\/content\/text\?download=1$/);
});
