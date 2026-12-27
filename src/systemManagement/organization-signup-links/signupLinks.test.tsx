import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { apiRequest } from "../../api/client";
import { ApiError } from "../../api/errors";
import { ToastProvider } from "../../components/ToastProvider";
import { defaultAudioSplitSettings } from "../ai-usage-policies/api";
import { OrganizationSignupLinkDetailPage } from "./OrganizationSignupLinkDetailPage";
import { OrganizationSignupLinkNewPage } from "./OrganizationSignupLinkNewPage";
import { OrganizationSignupLinksPage } from "./OrganizationSignupLinksPage";

vi.mock("../../api/client");

const path = "/api/v1/system_admin/organization_signup_links";
const meta = { current_page: 1, per_page: 20, total_pages: 1, total_count: 1 };
const active = {
  id: 5,
  code: "PUBLIC-1",
  admin_name: "ポートフォリオ",
  ai_usage_policy: { id: 2, name: "試用" },
  audio_only_uploads: true,
  registration_method: "discord",
  status: "active",
  remaining_uses: 5 as number | null,
  used_count: 12,
  expires_at: null,
  revoked_at: null as string | null,
  created_by: { id: 1, display_name: "管理者" },
  created_at: "2026-12-20T00:00:00Z",
  lock_version: 3,
};
const policy = (id: number, name: string, limited: boolean) => ({
  id,
  name,
  ai_enabled: true,
  transcription_method: "gemini",
  cloud_correction: true,
  proper_noun_correction: false,
  usage_limits_enabled: limited,
  limits: {
    cloud_audio_daily_ms: null,
    cloud_audio_monthly_ms: null,
    summary_daily_requests: null,
    summary_monthly_requests: null,
  },
  storage_limit_bytes: limited ? 1024 : null,
  audio_split_settings: defaultAudioSplitSettings,
  default_policy: id === 1,
  lock_version: 0,
  organization_count: 0,
});
let link: typeof active;
let conflict: boolean;

beforeEach(() => {
  link = active;
  conflict = false;
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  vi.mocked(apiRequest)
    .mockReset()
    .mockImplementation(async (url, init) => {
      await Promise.resolve();
      if (url.endsWith("/auth/discord")) return { enabled: false };
      if (url.endsWith("/ai_usage_policies"))
        return {
          data: [policy(1, "標準", false), policy(2, "試用", true)],
          organizations: [],
          maximums: {},
        };
      if (url.includes("/organizations?"))
        return {
          data: [
            {
              id: 30,
              name: "丸山の組織",
              created_at: "2026-12-21T00:00:00Z",
              registrant: { id: 9, email: "maru@example.com", display_name: "丸山" },
            },
          ],
          meta,
        };
      if (init?.method === "PATCH") {
        if (conflict) {
          link = { ...active, remaining_uses: 4, used_count: 13, lock_version: 4 };
          throw new ApiError(409, "最新の残り回数を確認してください");
        }
        const { remaining_uses } = init.body as { remaining_uses: number | null };
        link = {
          ...active,
          remaining_uses,
          status: remaining_uses === 0 ? "exhausted" : "active",
          lock_version: 4,
        };
      }
      if (url.endsWith("/revoke"))
        link = { ...active, status: "revoked", revoked_at: "2026-12-22T00:00:00Z" };
      return url.startsWith(`${path}?`) ? { data: [link], meta } : { data: link };
    });
});

function renderAt(entry: string) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <MemoryRouter
          initialEntries={[`/system-admin/organization-signup-links${entry}`]}
        >
          <Routes>
            <Route path="/system-admin/organization-signup-links">
              <Route index element={<OrganizationSignupLinksPage />} />
              <Route path="new" element={<OrganizationSignupLinkNewPage />} />
              <Route
                path=":signupLinkId"
                element={<OrganizationSignupLinkDetailPage />}
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const patches = () =>
  vi
    .mocked(apiRequest)
    .mock.calls.filter(([, init]) => init?.method === "PATCH")
    .map(([, init]) => init?.body);

it("残り回数と累計を分けて一覧に示す", async () => {
  renderAt("");
  const row = (await screen.findByRole("link", { name: "ポートフォリオ" })).closest(
    "tr",
  )!;
  for (const text of ["利用可能", "5回", "12回", "Discordのみ", "試用", "期限なし"])
    expect(within(row).getByText(text)).toBeVisible();
});

it("無制限で発行でき、上限の無いポリシーでは注意を示す", async () => {
  renderAt("/new");
  fireEvent.change(await screen.findByLabelText(/管理用の名称/), {
    target: { value: " LP " },
  });
  expect(screen.getByText(/上限がありません/)).toBeVisible();
  fireEvent.change(screen.getByLabelText(/AI利用ポリシー/), { target: { value: "2" } });
  expect(screen.queryByText(/上限がありません/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/登録方法/), { target: { value: "email" } });
  fireEvent.click(screen.getByLabelText("回数を制限しない"));
  expect(screen.getByRole("spinbutton")).toBeDisabled();
  fireEvent.click(screen.getByLabelText(/音声ファイルだけ/));
  fireEvent.click(screen.getByRole("button", { name: "招待リンクを発行" }));
  await waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(path, {
      method: "POST",
      body: {
        admin_name: "LP",
        ai_usage_policy_id: 2,
        audio_only_uploads: true,
        registration_method: "email",
        remaining_uses: null,
      },
    }),
  );
  expect(await screen.findByRole("heading", { name: "ポートフォリオ" })).toBeVisible();
});

it("Discordの認証情報が無いサーバーでDiscordのみを選ぶと、登録できないことを示す", async () => {
  renderAt("/new");
  fireEvent.change(await screen.findByLabelText(/登録方法/), {
    target: { value: "discord" },
  });
  expect(await screen.findByText(/Discordの認証情報が設定されていない/)).toBeVisible();
});

it("URL と作成された組織を示し、残り0回で止めても URL を残す", async () => {
  renderAt("/5");
  expect(await screen.findByText("Discordのみ")).toBeVisible();
  expect(await screen.findByLabelText("直接登録用URL")).toHaveValue(
    `${window.location.origin}/sign-up/invite?invite=PUBLIC-1`,
  );
  expect(await screen.findByRole("link", { name: "丸山の組織" })).toHaveAttribute(
    "href",
    "/system-admin/organizations/30",
  );
  fireEvent.change(screen.getByRole("spinbutton"), {
    target: { value: "0" },
  });
  fireEvent.click(screen.getByRole("button", { name: "残り回数を変更" }));
  expect(await screen.findByText("残り0回（停止中）")).toBeVisible();
  expect(patches()).toEqual([{ remaining_uses: 0, lock_version: 3 }]);
  expect(screen.getByLabelText("直接登録用URL")).toBeVisible();
});

it("競合したら最新の残り回数を入れ直し、次は新しい版で送る", async () => {
  conflict = true;
  renderAt("/5");
  fireEvent.change(await screen.findByRole("spinbutton"), {
    target: { value: "6" },
  });
  fireEvent.click(screen.getByRole("button", { name: "残り回数を変更" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "最新の残り回数を確認してください",
  );
  await waitFor(() => expect(screen.getByRole("spinbutton")).toHaveValue(4));
  conflict = false;
  fireEvent.click(screen.getByRole("button", { name: "残り回数を変更" }));
  await waitFor(() =>
    expect(patches()).toEqual([
      { remaining_uses: 6, lock_version: 3 },
      { remaining_uses: 4, lock_version: 4 },
    ]),
  );
});

it("確認してから無効化し、その後は URL と変更の操作を出さない", async () => {
  renderAt("/5");
  fireEvent.click(await screen.findByRole("button", { name: "無効化する" }));
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "無効化する" }),
  );
  expect(await screen.findByText("無効化した日時")).toBeVisible();
  expect(screen.queryByLabelText("直接登録用URL")).not.toBeInTheDocument();
  expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
  expect(await screen.findByRole("link", { name: "丸山の組織" })).toBeVisible();
});
