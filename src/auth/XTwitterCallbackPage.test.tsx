import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { XTwitterCallbackPage } from "./XTwitterCallbackPage";

let callback: Response;
let bodies: unknown[];

beforeEach(() => {
  bodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.endsWith("/auth/x_twitter/callback")) {
        bodies.push(JSON.parse(init?.body as string));
        return Promise.resolve(callback);
      }
      if (url.endsWith("/csrf_token"))
        return Promise.resolve(json({ csrf_token: "csrf" }));
      return Promise.resolve(
        json({
          data: { id: 1, email: null, x_twitter_username: "maru", role: "member" },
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
    "このXアカウントは登録されていません。招待リンクから新規登録してください";
  callback = json(
    { error: { code: "x_twitter_account_not_registered", message } },
    401,
  );
  renderAt("?code=c&state=s");
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(screen.getByRole("link", { name: "ログイン画面へ" })).toHaveAttribute(
    "href",
    "/sign-in",
  );
});

it("認可画面で断って戻ったときは、サーバーへ送らない", () => {
  renderAt("?error=access_denied&state=s");
  expect(screen.getByRole("alert")).toHaveTextContent("Xでの認証は完了していません");
  expect(bodies).toEqual([]);
});

function renderAt(query: string) {
  render(
    <StrictMode>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter initialEntries={[`/auth/x_twitter/callback${query}`]}>
          <Routes>
            <Route path="/auth/x_twitter/callback" element={<XTwitterCallbackPage />} />
            <Route path="/organizations/30/drive" element={<p>作成した組織</p>} />
            <Route path="/organization-invitations/a" element={<p>招待の確認</p>} />
          </Routes>
        </MemoryRouter>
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
