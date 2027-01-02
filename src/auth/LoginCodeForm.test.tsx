import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/errors";
import type { CurrentUser } from "../api/schemas";
import { ToastProvider } from "../components/ToastProvider";
import { fetchCurrentUser, login, verifyLoginCode } from "./api";
import { LoginPage } from "./LoginPage";
import { rememberLoginRequest } from "./loginRequest";

vi.mock("./discordApi", async (original) => ({
  ...(await original<typeof import("./discordApi")>()),
  fetchDiscordAvailability: vi.fn(() => Promise.resolve(false)),
}));
vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  fetchCurrentUser: vi.fn(),
  login: vi.fn(),
  verifyLoginCode: vi.fn(),
}));

const codeField = () => screen.queryByLabelText(/^メールに記載の確認コード/);

beforeEach(() => {
  localStorage.clear();
  vi.mocked(login).mockReset().mockResolvedValue({});
  vi.mocked(verifyLoginCode).mockReset().mockResolvedValue({});
  vi.mocked(fetchCurrentUser)
    .mockReset()
    .mockResolvedValue({ id: 1, memberships: [] } as unknown as CurrentUser);
});

describe("確認コードでのログイン", () => {
  it("メールを送信した後に入力でき、ログインすると元の画面へ進む", async () => {
    const router = renderLogin();
    expect(codeField()).toBeNull();
    await userEvent.type(screen.getByLabelText("メールアドレス"), "a@example.com");
    await userEvent.click(screen.getByRole("button", { name: "メールを送信" }));

    await userEvent.type(
      await screen.findByLabelText("メールに記載の確認コード"),
      "1234 5678",
    );
    await userEvent.click(screen.getByRole("button", { name: "確認コードでログイン" }));
    expect(await screen.findByText("ドライブ")).toBeVisible();
    expect(verifyLoginCode).toHaveBeenCalledWith("1234 5678");
    expect(router.state.location.pathname).toBe("/");
  });

  it("間違えたときは理由を示し、入力し直せる", async () => {
    rememberLoginRequest();
    vi.mocked(verifyLoginCode).mockRejectedValue(
      new ApiError(401, "確認コードが正しくありません", [], "invalid_login_code"),
    );
    renderLogin();
    await userEvent.type(codeField()!, "1");
    await userEvent.click(screen.getByRole("button", { name: "確認コードでログイン" }));
    expect(await screen.findByText("確認コードが正しくありません")).toBeVisible();
    await userEvent.type(codeField()!, "2");
    expect(screen.queryByText("確認コードが正しくありません")).toBeNull();
  });

  it("アプリが開き直されても、メールの有効期限までは入力できる", () => {
    rememberLoginRequest();
    renderLogin();
    expect(codeField()).toBeVisible();
  });

  it("期限を過ぎた後と、新規登録では出さない", () => {
    rememberLoginRequest();
    renderLogin("register");
    expect(codeField()).toBeNull();

    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 16 * 60_000);
    renderLogin();
    expect(codeField()).toBeNull();
  });
});

function renderLogin(mode: "login" | "register" = "login") {
  const router = createMemoryRouter(
    [
      { path: "/", element: <p>ドライブ</p> },
      { path: "/sign-in", element: <LoginPage mode={mode} /> },
    ],
    { initialEntries: ["/sign-in"] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return router;
}
