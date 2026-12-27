import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ToastProvider } from "../components/ToastProvider";
import { AuthContext, type AuthContextValue } from "./AuthContext";
import { DiscordCallbackPage } from "./DiscordCallbackPage";

let callback: Response;
let bodies: unknown[];

beforeEach(() => {
  bodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.endsWith("/auth/discord/callback")) {
        bodies.push(JSON.parse(init?.body as string));
        return Promise.resolve(callback);
      }
      if (url.endsWith("/csrf_token"))
        return Promise.resolve(json({ csrf_token: "csrf" }));
      return Promise.resolve(
        json({
          data: { id: 1, email: null, discord_username: "maru", role: "member" },
        }),
      );
    }),
  );
});
afterEach(() => localStorage.clear());

it("認可コードを一度だけ送り、作成した組織を開く", async () => {
  callback = json({ created_organization: { id: 30, name: "丸山の組織" } });
  renderAt("?code=c&state=s");
  expect(await screen.findByText("作成した組織")).toBeVisible();
  expect(bodies).toEqual([{ code: "c", state: "s" }]);
});

it("ログインでは、招待を確認していた画面へ戻る", async () => {
  localStorage.setItem("mitsubachi.auth.returnPath", "/organization-invitations/a");
  callback = json({ created_organization: null });
  renderAt("?code=c&state=s");
  expect(await screen.findByText("招待の確認")).toBeVisible();
});

it("断られた理由を示す", async () => {
  const message =
    "このDiscordアカウントは登録されていません。招待リンクから新規登録してください";
  callback = json({ error: { code: "discord_account_not_registered", message } }, 401);
  renderAt("?code=c&state=s");
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(screen.getByRole("link", { name: "ログイン画面へ" })).toHaveAttribute(
    "href",
    "/sign-in",
  );
});

it("認可画面で断って戻ったときは、サーバーへ送らない", () => {
  renderAt("?error=access_denied&state=s");
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Discordでの認証は完了していません",
  );
  expect(bodies).toEqual([]);
});

it("連携では、保存済みの戻り先を使わずに設定の画面へ戻る", async () => {
  localStorage.setItem("mitsubachi.auth.returnPath", "/organization-invitations/a");
  callback = json({ linked: true, created_organization: null });
  renderAt("?code=c&state=s", "authenticated");
  expect(await screen.findByText("ユーザー情報")).toBeVisible();
  expect(screen.getByText("Discordアカウントを連携しました。")).toBeVisible();
});

it.each([
  ["discord_account_taken", "使用中", "使用中"],
  ["discord_authorization_failed", "内部", "Discordアカウントを連携できませんでした。"],
])(
  "連携を断られたときは、設定の画面へ案内する（%s）",
  async (code, message, expected) => {
    callback = json({ error: { code, message } }, 409);
    renderAt("?code=c&state=s", "authenticated");
    expect(await screen.findByRole("alert")).toHaveTextContent(expected);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/settings/user");
  },
);

it("連携を認可画面でキャンセルしたことを示す", () => {
  renderAt("?error=access_denied&state=s", "authenticated");
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Discord連携をキャンセルしました。",
  );
  expect(screen.getByRole("link")).toHaveAttribute("href", "/settings/user");
  expect(bodies).toEqual([]);
});

it("ログインの状態が分かるまで、ログイン用の案内を出さない", () => {
  renderAt("?error=access_denied&state=s", "checking");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

function renderAt(
  query: string,
  status: AuthContextValue["status"] = "unauthenticated",
) {
  render(
    <StrictMode>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <AuthContext.Provider value={{ status } as AuthContextValue}>
            <MemoryRouter initialEntries={[`/auth/discord/callback${query}`]}>
              <Routes>
                <Route
                  path="/auth/discord/callback"
                  element={<DiscordCallbackPage />}
                />
                <Route path="/organizations/30/drive" element={<p>作成した組織</p>} />
                <Route path="/settings/user" element={<p>ユーザー情報</p>} />
                <Route path="/organization-invitations/a" element={<p>招待の確認</p>} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </ToastProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
