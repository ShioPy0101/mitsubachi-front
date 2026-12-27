import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/errors";
import { ToastProvider } from "../components/ToastProvider";
import { LoginPage } from "./LoginPage";
import { registerByInvite } from "./api";
import {
  discordKeys,
  fetchDiscordAvailability,
  startDiscordAuthentication,
} from "./discordApi";

vi.mock("./discordApi", async (original) => ({
  ...(await original<typeof import("./discordApi")>()),
  fetchDiscordAvailability: vi.fn(),
  startDiscordAuthentication: vi.fn(),
}));

vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  registerByInvite: vi.fn(),
}));

function renderAuth(path: string | { pathname: string; state: unknown }) {
  const router = createMemoryRouter(
    [
      { path: "/sign-in", element: <LoginPage key="sign-in" mode="login" /> },
      { path: "/sign-up", element: <LoginPage key="sign-up" mode="register" /> },
    ],
    { initialEntries: [path] },
  );
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { router, client };
}

describe("authentication routes", () => {
  beforeEach(() => {
    vi.mocked(registerByInvite).mockReset();
    vi.mocked(fetchDiscordAvailability).mockReset().mockResolvedValue(true);
    vi.mocked(startDiscordAuthentication).mockReset();
  });

  const pick = async (name: "メールアドレス" | "Discord") =>
    fireEvent.click(await screen.findByRole("radio", { name }));

  it("starts registration with the email method and keeps an explicit choice of Discord", async () => {
    const { client } = renderAuth("/sign-up");
    expect(await screen.findByRole("radio", { name: "メールアドレス" })).toBeChecked();
    expect(screen.getByRole("button", { name: "メールを送信" })).toBeEnabled();

    await pick("Discord");
    // 再描画でも、Discord を使えるかの再確認に失敗しても、選んだ方法のまま。
    fireEvent.change(screen.getByLabelText("招待コード"), { target: { value: "a" } });
    vi.mocked(fetchDiscordAvailability).mockRejectedValue(new Error("offline"));
    await act(() => client.refetchQueries({ queryKey: discordKeys.availability }));
    expect(fetchDiscordAvailability).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("radio", { name: "Discord" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Discordで登録" })).toBeVisible();
    expect(screen.queryByText("メールアドレスの入力は不要です。")).toBeNull();
  });

  it("keeps the email login ready and switches to Discord without the email field", async () => {
    vi.mocked(startDiscordAuthentication).mockRejectedValue(
      new Error("Discordによる認証は利用できません"),
    );
    renderAuth("/sign-in");
    expect(screen.getByLabelText("メールアドレス")).toBeVisible();
    expect(
      screen.queryByText("入力したメールアドレスに確認メールを送信します。"),
    ).toBeNull();
    await pick("Discord");
    expect(screen.queryByText(/利用するのは、DiscordのユーザーID/)).toBeNull();
    expect(
      screen.queryByRole("textbox", { name: "メールアドレス" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discordでログイン" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Discordによる認証は利用できません",
    );
    expect(startDiscordAuthentication).toHaveBeenCalledWith({ inviteCode: undefined });
  });

  it.each([
    ["not configured", () => Promise.resolve(false)],
    ["not reachable", () => Promise.reject(new Error("offline"))],
  ])("shows only the email login while Discord is %s", async (_label, availability) => {
    vi.mocked(fetchDiscordAvailability).mockImplementation(availability);
    renderAuth("/sign-in");
    await waitFor(() => expect(fetchDiscordAvailability).toHaveBeenCalled());
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "メールを送信" })).toBeEnabled();
  });

  it("shows why a typed code cannot be used with Discord at the shared code field", async () => {
    const message = "この招待コードでは、Discordで登録できません";
    vi.mocked(startDiscordAuthentication).mockRejectedValue(
      new ApiError(401, message, [], "invalid_invitation"),
    );
    renderAuth("/sign-up");
    await pick("Discord");
    fireEvent.click(screen.getByRole("button", { name: "Discordで登録" }));
    expect(await screen.findByText("招待コードを入力してください。")).toBeVisible();
    expect(startDiscordAuthentication).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: /招待コード/ }), {
      target: { value: "individual" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Discordで登録" }));
    expect(await screen.findByText(message)).toBeVisible();
    expect(startDiscordAuthentication).toHaveBeenCalledWith({
      inviteCode: "individual",
    });
  });

  it("submits only the chosen method when Enter is pressed in the shared code field", async () => {
    vi.mocked(startDiscordAuthentication).mockRejectedValue(new Error("停止中"));
    const user = userEvent.setup();
    renderAuth("/sign-up");
    await pick("Discord");
    await user.type(screen.getByLabelText("招待コード"), "typed{Enter}");
    await waitFor(() =>
      expect(startDiscordAuthentication).toHaveBeenCalledWith({ inviteCode: "typed" }),
    );
    expect(registerByInvite).not.toHaveBeenCalled();
  });

  it.each([
    ["/settings/user", "ログイン後にユーザー情報の画面へ戻ります。", "/settings/user"],
    ["//evil.example", null, null],
  ])("returns only to a known page after login: %s", (pathname, text, saved) => {
    localStorage.removeItem("mitsubachi.auth.returnPath");
    renderAuth({ pathname: "/sign-in", state: { from: { pathname } } });
    expect(screen.getByRole("button", { name: "メールを送信" })).toBeVisible();
    if (text) {
      expect(screen.getByText(text)).toBeVisible();
    } else {
      expect(screen.queryByText(/ログイン後に.*戻ります。/)).toBeNull();
    }
    expect(localStorage.getItem("mitsubachi.auth.returnPath")).toBe(saved);
  });

  it("opens registration directly", () => {
    renderAuth("/sign-up");
    expect(screen.getByRole("heading", { name: "招待コードで登録" })).toBeVisible();
    expect(screen.getByLabelText("招待コード")).toBeEnabled();
  });

  it("follows browser history between sign-in and registration", async () => {
    const { router } = renderAuth("/sign-in");
    expect(screen.queryByLabelText("招待コード")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "招待コードで登録する" }));
    expect(await screen.findByLabelText("招待コード")).toBeVisible();
    expect(router.state.location.pathname).toBe("/sign-up");
    await router.navigate(-1);
    expect(await screen.findByRole("heading", { name: "ログイン" })).toBeVisible();
    await router.navigate(1);
    expect(await screen.findByLabelText("招待コード")).toBeVisible();
  });

  it("shows why the server refused a registration", async () => {
    vi.mocked(registerByInvite).mockRejectedValue(
      new ApiError(409, "この表示名は既に使用されています"),
    );
    renderAuth("/sign-up");
    fireEvent.change(screen.getByRole("textbox", { name: "メールアドレス" }), {
      target: { value: "guest@example.test" },
    });
    fireEvent.change(screen.getByLabelText("招待コード"), {
      target: { value: "fixture" },
    });
    fireEvent.click(screen.getByRole("button", { name: "メールを送信" }));
    expect(await screen.findByText("この表示名は既に使用されています")).toBeVisible();
  });
});
