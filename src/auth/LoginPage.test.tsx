import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/errors";
import { ToastProvider } from "../components/ToastProvider";
import { fetchOrganizationInvitation } from "../organizationInvitations/api";
import { AuthContext, type AuthContextValue } from "./AuthContext";
import { LoginPage } from "./LoginPage";
import { checkRegistrationInvitation, registerByInvite } from "./api";
import { fetchDiscordAvailability, startDiscordAuthentication } from "./discordApi";

vi.mock("./discordApi", async (original) => ({
  ...(await original<typeof import("./discordApi")>()),
  fetchDiscordAvailability: vi.fn(),
  startDiscordAuthentication: vi.fn(),
}));

vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  checkRegistrationInvitation: vi.fn(),
  registerByInvite: vi.fn(),
}));

vi.mock("../organizationInvitations/api", async (original) => ({
  ...(await original<typeof import("../organizationInvitations/api")>()),
  fetchOrganizationInvitation: vi.fn(),
}));

function renderAuthPage(
  path: string | { pathname: string; state: unknown },
  status: AuthContextValue["status"] = "unauthenticated",
) {
  const router = createMemoryRouter(
    [
      { path: "/sign-in", element: <LoginPage key="sign-in" mode="login" /> },
      { path: "/sign-up", element: <LoginPage key="sign-up" mode="register" /> },
      { path: "/organization-invitations/:token", element: <p>確認画面</p> },
    ],
    { initialEntries: [path] },
  );
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <AuthContext.Provider value={{ status, user: null } as AuthContextValue}>
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { router, container };
}

const renderAuth = (...args: Parameters<typeof renderAuthPage>) =>
  renderAuthPage(...args).router;

describe("authentication routes", () => {
  beforeEach(() => {
    vi.mocked(checkRegistrationInvitation).mockReset();
    vi.mocked(registerByInvite).mockReset();
    vi.mocked(fetchDiscordAvailability).mockReset().mockResolvedValue(true);
    vi.mocked(startDiscordAuthentication).mockReset();
    vi.mocked(fetchOrganizationInvitation)
      .mockReset()
      .mockRejectedValue(new Error("招待が見つかりません"));
  });

  const invitationOf = (
    kind: "membership" | "tenant_creation" | "self_service_signup",
  ) => ({
    token: "a+b",
    kind,
    organization: { id: null, name: null },
    role: "organization_admin" as const,
    expires_at: "2026-12-30T00:00:00Z",
  });

  it("sends a signed-in user of a reservation URL to the confirmation", async () => {
    vi.mocked(checkRegistrationInvitation).mockResolvedValue(undefined);
    vi.mocked(fetchOrganizationInvitation).mockResolvedValue(
      invitationOf("tenant_creation"),
    );
    const router = renderAuth("/sign-up?invite=a%2Bb", "authenticated");
    expect(await screen.findByText("確認画面")).toBeVisible();
    expect(router.state.location.pathname).toBe("/organization-invitations/a%2Bb");
  });

  const pick = async (name: "メールアドレス" | "Discord") =>
    fireEvent.click(await screen.findByRole("radio", { name }));
  const selfServiceLink = (registration_method?: "any" | "email" | "discord") => {
    vi.mocked(checkRegistrationInvitation).mockResolvedValue(undefined);
    vi.mocked(fetchOrganizationInvitation).mockResolvedValue({
      ...invitationOf("self_service_signup"),
      registration_method,
    });
  };

  it("keeps the email login ready and switches to Discord without the email field", async () => {
    vi.mocked(startDiscordAuthentication).mockRejectedValue(
      new Error("Discordによる認証は利用できません"),
    );
    renderAuth("/sign-in");
    expect(screen.getByLabelText("メールアドレス")).toBeVisible();
    await pick("Discord");
    expect(
      screen.queryByRole("textbox", { name: "メールアドレス" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discordでログイン" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Discordによる認証は利用できません",
    );
    expect(startDiscordAuthentication).toHaveBeenCalledWith(undefined);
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

  it("asks how to register first, and explains the drive instead of organizations", async () => {
    selfServiceLink("any");
    vi.mocked(startDiscordAuthentication).mockRejectedValue(new Error("停止中"));
    const { container } = renderAuthPage("/sign-up?invite=a%2Bb");
    await screen.findByRole("radio", { name: "Discord" });
    expect(screen.getByLabelText("招待コード")).toHaveValue("a+b");
    expect(screen.queryByLabelText("表示名")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /送信|登録/ })).not.toBeInTheDocument();
    expect(
      screen.getByText("登録すると、自分専用のドライブを利用できます。"),
    ).toBeVisible();

    await pick("メールアドレス");
    expect(
      screen.getByText("入力したメールアドレスに確認メールを送信します。"),
    ).toBeVisible();
    expect(screen.getByLabelText("表示名")).toBeVisible();

    await pick("Discord");
    expect(screen.getByText("メールアドレスの入力は不要です。")).toBeVisible();
    expect(screen.queryByLabelText("表示名")).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent(/組織|管理者/);
    fireEvent.click(screen.getByRole("button", { name: "Discordで登録" }));
    await waitFor(() => expect(startDiscordAuthentication).toHaveBeenCalledWith("a+b"));
  });

  it("shows only Discord for a Discord-only link", async () => {
    selfServiceLink("discord");
    renderAuth("/sign-up?invite=a%2Bb");
    expect(await screen.findByRole("button", { name: "Discordで登録" })).toBeVisible();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("メールアドレス")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("表示名")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /メール/ })).not.toBeInTheDocument();
  });

  it("offers nothing for a Discord-only link while Discord is not configured", async () => {
    vi.mocked(fetchDiscordAvailability).mockResolvedValue(false);
    selfServiceLink("discord");
    renderAuth("/sign-up?invite=a%2Bb");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "現在、この招待リンクでは登録できません",
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each([
    ["an email-only link", "email", true],
    ["a link for both while Discord is not configured", "any", false],
  ] as const)("shows only the email form for %s", async (_label, method, available) => {
    vi.mocked(fetchDiscordAvailability).mockResolvedValue(available);
    selfServiceLink(method);
    renderAuth("/sign-up?invite=a%2Bb");
    expect(await screen.findByLabelText("メールアドレス")).toBeVisible();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Discordで/ }),
    ).not.toBeInTheDocument();
  });

  it.each(["membership", "tenant_creation"] as const)(
    "does not offer Discord for a %s invitation",
    async (kind) => {
      vi.mocked(checkRegistrationInvitation).mockResolvedValue(undefined);
      vi.mocked(fetchOrganizationInvitation).mockResolvedValue(invitationOf(kind));
      renderAuth("/sign-up?invite=a%2Bb");
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "メールを送信" })).toBeEnabled(),
      );
      expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    },
  );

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
    expect(startDiscordAuthentication).toHaveBeenCalledWith("individual");
  });

  it("submits only the chosen method when Enter is pressed in the shared code field", async () => {
    vi.mocked(startDiscordAuthentication).mockRejectedValue(new Error("停止中"));
    const user = userEvent.setup();
    renderAuth("/sign-up");
    await pick("Discord");
    await user.type(screen.getByLabelText("招待コード"), "typed{Enter}");
    await waitFor(() =>
      expect(startDiscordAuthentication).toHaveBeenCalledWith("typed"),
    );
    expect(registerByInvite).not.toHaveBeenCalled();
  });

  it("does not let a signed-in user use a self-service link", async () => {
    vi.mocked(checkRegistrationInvitation).mockResolvedValue(undefined);
    vi.mocked(fetchOrganizationInvitation).mockResolvedValue(
      invitationOf("self_service_signup"),
    );
    renderAuth("/sign-up?invite=a%2Bb", "authenticated");
    expect(await screen.findByText("新規登録専用のリンクです")).toBeVisible();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("registers a new user from a self-service link", async () => {
    vi.mocked(checkRegistrationInvitation).mockResolvedValue(undefined);
    vi.mocked(registerByInvite).mockResolvedValue({ message: "ok" });
    vi.mocked(fetchOrganizationInvitation).mockResolvedValue(
      invitationOf("self_service_signup"),
    );
    renderAuth("/sign-up?invite=a%2Bb");
    expect(await screen.findByRole("heading", { name: "新規登録" })).toBeVisible();
    await pick("メールアドレス");
    fireEvent.change(screen.getByRole("textbox", { name: "メールアドレス" }), {
      target: { value: "new@example.com" },
    });
    fireEvent.click(await screen.findByRole("button", { name: "メールを送信" }));
    expect(
      await screen.findByText(
        /登録済みのメールアドレスには、ログイン用のリンクが届きます/,
      ),
    ).toBeVisible();
    expect(registerByInvite).toHaveBeenCalledWith("new@example.com", "a+b", "");
  });

  it("lets an existing user sign in from a reservation URL and return to it", async () => {
    vi.mocked(checkRegistrationInvitation).mockResolvedValue(undefined);
    vi.mocked(fetchOrganizationInvitation).mockResolvedValue(
      invitationOf("tenant_creation"),
    );
    renderAuth("/sign-up?invite=a%2Bb");
    // 新規ユーザーには通常の登録と同じ入力だけを求める。
    expect(screen.queryByLabelText(/組織名/)).toBeNull();
    fireEvent.click(
      await screen.findByRole("link", { name: "アカウントをお持ちの方はログイン" }),
    );
    expect(
      await screen.findByText("ログイン後に招待確認画面へ戻ります。"),
    ).toBeVisible();
    expect(localStorage.getItem("mitsubachi.auth.returnPath")).toBe(
      "/organization-invitations/a%2Bb",
    );
  });

  it.each([
    ["/settings/user", "ログイン後にユーザー情報の画面へ戻ります。", "/settings/user"],
    ["//evil.example", "入力したメールアドレスに確認メールを送信します。", null],
  ])("returns only to a known page after login: %s", (pathname, text, saved) => {
    localStorage.removeItem("mitsubachi.auth.returnPath");
    renderAuth({ pathname: "/sign-in", state: { from: { pathname } } });
    expect(screen.getByText(text)).toBeVisible();
    expect(localStorage.getItem("mitsubachi.auth.returnPath")).toBe(saved);
  });

  it("keeps the registration form for an ordinary invitation while signed in", async () => {
    vi.mocked(checkRegistrationInvitation).mockResolvedValue(undefined);
    vi.mocked(fetchOrganizationInvitation).mockResolvedValue(
      invitationOf("membership"),
    );
    renderAuth("/sign-up?invite=a%2Bb", "authenticated");
    expect(await screen.findByRole("link", { name: "ログインへ戻る" })).toBeVisible();
  });
  it("opens registration directly", () => {
    renderAuth("/sign-up");
    expect(screen.getByRole("heading", { name: "招待コードで登録" })).toBeVisible();
    expect(screen.getByLabelText("招待コード")).toBeEnabled();
  });

  it("follows browser history between sign-in and registration", async () => {
    const router = renderAuth("/sign-in");
    expect(screen.queryByLabelText("招待コード")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "招待コードで登録する" }));
    expect(await screen.findByLabelText("招待コード")).toBeVisible();
    expect(router.state.location.pathname).toBe("/sign-up");
    await router.navigate(-1);
    expect(await screen.findByRole("heading", { name: "ログイン" })).toBeVisible();
    await router.navigate(1);
    expect(await screen.findByLabelText("招待コード")).toBeVisible();
  });

  it("checks an invite from a URL without submitting a registration and preserves the exact code", async () => {
    vi.mocked(checkRegistrationInvitation).mockResolvedValue(undefined);
    vi.mocked(registerByInvite).mockResolvedValue({});
    renderAuth("/sign-up?invite=fixture%2Bcode");
    const code = screen.getByLabelText("招待コード");
    expect(code).toHaveValue("fixture+code");
    expect(code).toHaveAttribute("readonly");
    const submit = await screen.findByRole("button", { name: "メールを送信" });
    await waitFor(() => expect(submit).toBeEnabled());
    expect(checkRegistrationInvitation).toHaveBeenCalledWith(
      "fixture+code",
      expect.any(AbortSignal),
    );
    expect(registerByInvite).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("メールアドレス"), {
      target: { value: "guest@example.test" },
    });
    fireEvent.click(submit);
    expect(
      await screen.findByText(
        "メールを送信しました。受信したリンクから続行してください。",
      ),
    ).toBeVisible();
    expect(registerByInvite).toHaveBeenCalledWith(
      "guest@example.test",
      "fixture+code",
      "",
    );
  });

  it("lets a mistyped email be corrected and sent again with the same code", async () => {
    vi.mocked(checkRegistrationInvitation).mockResolvedValue(undefined);
    vi.mocked(registerByInvite).mockResolvedValue({});
    renderAuth("/sign-up?invite=fixture");
    const submit = await screen.findByRole("button", { name: "メールを送信" });
    await waitFor(() => expect(submit).toBeEnabled());
    const email = screen.getByLabelText("メールアドレス");
    fireEvent.change(email, { target: { value: "typo@example.test" } });
    fireEvent.click(submit);
    expect(
      await screen.findByText(/typo@example\.test に確認メールを送信しました/),
    ).toBeVisible();

    fireEvent.change(email, { target: { value: "right@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "メールを再送信" }));
    expect(
      await screen.findByText(/right@example\.test に確認メールを送信しました/),
    ).toBeVisible();
    expect(vi.mocked(registerByInvite).mock.calls.map((call) => call[1])).toEqual([
      "fixture",
      "fixture",
    ]);
  });

  it("shows why the server refused a registration", async () => {
    vi.mocked(registerByInvite).mockRejectedValue(
      new ApiError(409, "この表示名は既に使用されています"),
    );
    renderAuth("/sign-up");
    await pick("メールアドレス");
    fireEvent.change(screen.getByRole("textbox", { name: "メールアドレス" }), {
      target: { value: "guest@example.test" },
    });
    fireEvent.change(screen.getByLabelText("招待コード"), {
      target: { value: "fixture" },
    });
    fireEvent.click(screen.getByRole("button", { name: "メールを送信" }));
    expect(await screen.findByText("この表示名は既に使用されています")).toBeVisible();
  });

  it("shows an expired URL invitation without offering registration", async () => {
    vi.mocked(checkRegistrationInvitation).mockRejectedValue(
      new Error("招待リンクの有効期限が切れています"),
    );
    renderAuth("/sign-up?invite=expired-fixture");
    expect(await screen.findByText("招待リンクの有効期限が切れています")).toBeVisible();
    expect(screen.getByRole("button", { name: "メールを送信" })).toBeDisabled();
    expect(registerByInvite).not.toHaveBeenCalled();
  });
});
