import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { it, expect, vi } from "vitest";
import { apiRequest } from "../../api/client";
import { AiAuditPage } from "./AiAuditPage";

vi.mock("../../api/client", async (original) => ({
  ...(await original<typeof import("../../api/client")>()),
  apiRequest: vi.fn(),
}));

it("distinguishes providers and the exact configured limit in the audit log", async () => {
  const details = [
    {
      limit_scope: "membership",
      limit_period: "daily",
      limit_unit: "request_count",
      limit_maximum: 20,
      limit_used: 20,
      limit_requested: 1,
    },
    {
      failure_source: "gateway",
      failure_code: "gateway_concurrency",
      gateway_status: 429,
    },
    {
      failure_source: "gemini",
      failure_code: "provider_limit",
      provider_status: 429,
      gateway_status: 502,
    },
    {
      failure_source: "workers_ai",
      failure_code: "provider_error",
      provider_status: 503,
    },
    {
      failure_source: "gateway",
      failure_code: "quota_rpd",
      gateway_status: 429,
    },
    {},
    { model: "gemini-3.1-flash-lite", request_count: 1 },
    {
      failure_source: "gemini",
      failure_code: "provider_rpm_limit",
      retry_attempt: 1,
      retry_delay_seconds: 65,
    },
    {
      failure_source: "gateway",
      failure_code: "development_limit",
      gateway_status: 429,
      limit_scope: "system",
      limit_period: "process",
      limit_unit: "request_count",
      limit_maximum: 20,
      limit_requested: 1,
    },
    {
      failure_source: "gateway",
      failure_code: "gateway_authentication_failed",
      gateway_status: 403,
    },
    {
      failure_source: "gateway",
      failure_code: "gateway_settings_unavailable",
    },
  ];
  vi.mocked(apiRequest).mockResolvedValue({
    data: details.map((detail, index) => ({
      id: index + 1,
      created_at: "2026-12-06T00:00:00Z",
      organization_id: 13,
      actor_user_id: 12,
      audio_job_id: 20,
      analysis_id: 68,
      event:
        index > 8
          ? "failed"
          : index === 7
            ? "retry_scheduled"
            : index === 6
              ? "completed"
              : "usage_rejected",
      operation: index === 4 || index === 7 ? "collection_review" : "summary",
      details: detail,
    })),
    meta: { current_page: 1, per_page: 20, total_count: 11, total_pages: 1 },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AiAuditPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const auth = await screen.findByRole("row", {
    name: /Gatewayの送信元IPまたは認証設定を確認してください/,
  });
  expect(auth).toHaveTextContent("Gateway HTTP 403");
  expect(
    screen.getByText("Gatewayの上限設定を取得できませんでした"),
  ).toBeInTheDocument();

  const membership = await screen.findByRole("row", {
    name: /ユーザーの日次リクエスト回数上限/,
  });
  expect(
    within(membership).getByRole("cell", { name: "Mitsubachi" }),
  ).toBeInTheDocument();
  expect(membership).toHaveTextContent("上限 20回 · 計上済み 20回 · 今回の予約 1回");
  const gateway = screen.getByRole("row", { name: /Gatewayの同時実行数上限/ });
  expect(within(gateway).getByRole("cell", { name: "AI Gateway" })).toBeInTheDocument();
  const correction = screen.getByRole("row", { name: /提供元 HTTP 429/ });
  expect(within(correction).getByRole("cell", { name: "Gemini" })).toBeInTheDocument();
  const workers = screen.getByRole("row", { name: /提供元 HTTP 503/ });
  expect(
    within(workers).getByRole("cell", { name: "Cloudflare Workers AI" }),
  ).toBeInTheDocument();
  const daily = screen.getByRole("row", { name: /PROVIDER_LIMITS/ });
  expect(within(daily).getByRole("cell", { name: "全体補正" })).toBeInTheDocument();
  expect(daily).toHaveTextContent("1日のリクエスト数（RPD）の利用枠で待機");
  const scheduled = screen.getByRole("row", { name: /毎分リクエスト数上限（RPM）/ });
  expect(scheduled).toHaveTextContent("Gemini");
  expect(scheduled).toHaveTextContent("65秒後に再試行（1回目）");
  const devkit = screen.getByRole("row", { name: /開発用Gatewayのリクエスト回数上限/ });
  expect(
    within(devkit).getByRole("cell", {
      name: "開発用Gatewayのリクエスト回数上限",
    }),
  ).toBeVisible();
  expect(devkit).toHaveTextContent("上限 20回");
  expect(devkit).toHaveTextContent("文字起こしとAI補正で共用");
  expect(devkit).not.toHaveTextContent("計上済み");
  expect(screen.getByText("拒否時の上限種別は未記録です")).toBeInTheDocument();
  fireEvent.click(screen.getByText("詳細", { selector: "summary" }));
  // システム管理画面では、プールから実際に使われたモデル名をそのまま表示する。
  expect(screen.getByText("モデル gemini-3.1-flash-lite")).toBeVisible();
});

it("loads the POST body only after expanding the audit column", async () => {
  vi.mocked(apiRequest).mockClear();
  const post = {
    destination:
      "https://generativelanguage.googleapis.com/v1beta/models/test:generateContent",
    sent_at: "2026-12-06T00:00:00Z",
    gateway_request_id: "gateway-example",
    provider_request_id: "provider-example",
    status: 503,
  };
  vi.mocked(apiRequest)
    .mockResolvedValueOnce({
      data: [
        {
          id: 42,
          created_at: post.sent_at,
          organization_id: 13,
          actor_user_id: 12,
          audio_job_id: 20,
          analysis_id: 68,
          event: "failed",
          operation: "summary",
          provider_posts: [post],
          details: {},
        },
      ],
      meta: { current_page: 1, per_page: 20, total_count: 1, total_pages: 1 },
    })
    .mockResolvedValueOnce({
      data: [
        {
          ...post,
          body: { contents: [{ parts: [{ text: "テスト用の文字起こし" }] }] },
        },
      ],
    });

  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AiAuditPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const expand = await screen.findByRole("button", { name: "1件 · HTTP 503" });
  expect(screen.getByRole("columnheader", { name: "外部APIへのPOST" })).toBeVisible();
  expect(apiRequest).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/テスト用の文字起こし/)).toBeNull();
  fireEvent.click(expand);

  expect(await screen.findByText(/テスト用の文字起こし/)).toBeVisible();
  expect(screen.getByText(post.destination)).toBeVisible();
  expect(screen.getByText(/provider-example/)).toBeVisible();
  const [detailPath, options] = vi.mocked(apiRequest).mock.lastCall ?? [];
  expect(detailPath).toBe("/api/v1/system_admin/ai_audit_events/42");
  expect(options?.signal).toBeInstanceOf(AbortSignal);
});

it("labels batch transcription failures and keeps provider identifiers intact", async () => {
  vi.mocked(apiRequest).mockResolvedValue({
    data: [
      {
        id: 1,
        created_at: "2026-12-15T02:51:09Z",
        organization_id: 9,
        actor_user_id: 9,
        audio_job_id: 55,
        analysis_id: null,
        event: "failed",
        operation: "transcription",
        details: {
          failure_source: "mitsubachi",
          failure_code: "incomplete_transcription",
          gateway_request_id: "2b19b87c-acf4-4c2a-a9a6-3e93d9bb87ff",
        },
      },
      {
        id: 2,
        created_at: "2026-12-15T02:51:09Z",
        organization_id: 9,
        actor_user_id: 9,
        audio_job_id: 55,
        analysis_id: null,
        event: "failed",
        operation: "collection_review",
        details: {
          failure_source: "mitsubachi",
          failure_code: "review_stalled",
          failure_class: "stalled",
        },
      },
      {
        id: 3,
        created_at: "2026-12-15T02:51:07Z",
        organization_id: 9,
        actor_user_id: 9,
        audio_job_id: 55,
        analysis_id: null,
        event: "claimed",
        operation: "transcription",
        details: {
          batch_id: 61,
          provider: "gemini_transcribe",
          segment_count: 3,
          model: "gemini-transcribe-1",
        },
      },
    ],
    meta: { current_page: 1, per_page: 20, total_count: 3, total_pages: 1 },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AiAuditPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const failed = await screen.findByRole("row", { name: /2b19b87c/ });
  expect(failed).toHaveTextContent(
    "文字起こしの単語の時刻を素材に対応付けられませんでした",
  );
  expect(failed).not.toHaveTextContent("解析に失敗");
  expect(
    screen.getByText(
      "待機理由がないまま30分以上進展がなかったため全体補正を止めました",
    ),
  ).toBeInTheDocument();
  // 停止させた側は、提供元の失敗と混同しない区分で表示する。
  expect(screen.getByText("区分 待つ理由がないまま進展なし")).toBeInTheDocument();
  // システム管理画面では、実際に使ったモデル名を表示する。
  expect(screen.getByText(/モデル gemini-transcribe-1/)).toBeInTheDocument();
  fireEvent.click(screen.getByText("詳細", { selector: "summary" }));
  expect(screen.getByText(/"provider": "クラウド文字起こし"/)).toBeVisible();
  expect(screen.queryByText(/クラウド補正_transcribe/)).not.toBeInTheDocument();
});

it("shows the audio kept at each stage and what was actually sent", async () => {
  vi.mocked(apiRequest).mockResolvedValue({
    data: [
      {
        id: 1,
        created_at: "2026-12-20T02:51:09Z",
        organization_id: 9,
        actor_user_id: 9,
        audio_job_id: 55,
        analysis_id: null,
        event: "audio_metrics",
        operation: "transcription",
        details: {
          material_kind: "files",
          source_duration_ms: 10_000,
          material_ms: 5000,
          logical_input_ms: 2800,
          gap_ms: 250,
          sent_audio_ms: 6100,
          send_attempts: 2,
          material_to_recognition_reduction_percent: 44,
          total_reduction_percent: 72,
        },
      },
      {
        id: 2,
        created_at: "2026-12-20T02:51:07Z",
        organization_id: 9,
        actor_user_id: 9,
        audio_job_id: 56,
        analysis_id: null,
        event: "completed",
        operation: "split",
        details: {
          material_kind: "comparison",
          source_duration_ms: 2500,
          material_ms: 1700,
          recognition_ms: 1200,
        },
      },
    ],
    meta: { current_page: 1, per_page: 20, total_count: 2, total_pages: 1 },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AiAuditPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const summary = await screen.findByRole("row", { name: /音声長の集計/ });
  expect(summary).toHaveTextContent(
    "元 10.0秒 / 素材 5.0秒 / AI入力 2.8秒（素材から −44%、元から −72%） / 空白 0.3秒 / 送信 6.1秒（2回）",
  );
  // 命名のみの区間は素材を作っていない比較用の長さ。
  expect(
    screen.getByText("元 2.5秒 / 比較用区間 1.7秒 / AI入力 1.2秒"),
  ).toBeInTheDocument();
});

it("shows a failed computation with its error, and reads what it was given only when opened", async () => {
  const row = (id: number, details: object) => ({
    id,
    created_at: "2027-01-02T01:00:00Z",
    organization_id: 9,
    actor_user_id: 9,
    audio_job_id: 55,
    analysis_id: null,
    event: "computation",
    operation: "collection_review",
    provider_posts: [],
    details,
  });
  const computation = {
    name: "station_correction",
    outcome: "failed",
    elapsed_ms: 1200,
    attempts: 1,
    failures: [
      { at: "2027-01-02T01:00:00Z", code: "object_cpu_exceeded", message: "exceeded" },
    ],
  };
  vi.mocked(apiRequest).mockImplementation((path) =>
    Promise.resolve(
      String(path).endsWith("/31")
        ? { data: [], computation_request: "次は鶴ガです" }
        : {
            data: [
              row(31, { computation, request_saved: true, gateway_request_id: "gw-1" }),
              row(32, { computation, request_expired_at: "2027-01-16T00:00:00Z" }),
            ],
            meta: { current_page: 1, per_page: 20, total_count: 2, total_pages: 1 },
          },
    ),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AiAuditPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  const [, saved, expired] = await screen.findAllByRole("row");
  expect(saved).toHaveTextContent("Gateway内の計算");
  expect(saved).toHaveTextContent("Gatewayの計算がCPU時間の上限を超えました");
  expect(saved).toHaveTextContent("計算の応答はありません");
  expect(saved).toHaveTextContent("gw-1");
  // 外部APIへのPOSTの列には何も出さない。
  expect(within(saved).getAllByRole("cell")[8]).toHaveTextContent(/^—$/);
  expect(within(expired).queryByRole("button")).toBeNull();
  const opened = () =>
    vi.mocked(apiRequest).mock.calls.filter(([path]) => String(path).endsWith("/31"));
  expect(opened()).toHaveLength(0);

  fireEvent.click(within(saved).getByRole("button", { name: "計算へ渡した内容" }));
  expect(await screen.findByText("次は鶴ガです")).toBeInTheDocument();
  expect(opened()).toHaveLength(1);
});
