import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "./api/errors";
import type { CurrentUser } from "./api/schemas";
import { cancelEmailChange, requestEmailChange, updateCurrentUser } from "./auth/api";
import { AuthContext } from "./auth/AuthContext";
import {
  fetchDiscordAvailability,
  requestDiscordLink,
  unlinkDiscord,
} from "./auth/discordApi";
import { ToastProvider } from "./components/ToastProvider";
import { UserSettingsPage } from "./UserSettingsPage";

vi.mock("./auth/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./auth/api")>();
  return {
    ...actual,
    updateCurrentUser: vi.fn(),
    requestEmailChange: vi.fn(),
    cancelEmailChange: vi.fn(),
  };
});

vi.mock("./auth/discordApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./auth/discordApi")>()),
  fetchDiscordAvailability: vi.fn(),
  requestDiscordLink: vi.fn(),
  unlinkDiscord: vi.fn(),
}));

const currentUser: CurrentUser = {
  id: 1,
  email: "current@example.com",
  pending_email: null,
  name: "Current User",
  display_name: "表示名テスト",
  role: "member",
  suspended: false,
  organization_id: 7,
  organization_name: "映像コミュニティ",
  organization: { id: 7, name: "映像コミュニティ" },
  memberships: [
    {
      organization: { id: 7, name: "映像コミュニティ" },
      role: "member",
      status: "active",
    },
  ],
};

describe("UserSettingsPage", () => {
  beforeEach(() => {
    vi.mocked(updateCurrentUser).mockReset();
    vi.mocked(requestEmailChange).mockReset();
    vi.mocked(cancelEmailChange).mockReset();
    vi.mocked(fetchDiscordAvailability).mockReset().mockResolvedValue(true);
    vi.mocked(requestDiscordLink).mockReset();
    // jsdom は dialog の開閉を実装していない。
    HTMLDialogElement.prototype.showModal = function showModal(
      this: HTMLDialogElement,
    ) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
      this.open = false;
    };
    vi.mocked(unlinkDiscord).mockReset();
  });

  it("shows current user and disables unchanged display name save", () => {
    renderPage(currentUser);

    expect(screen.getByDisplayValue("表示名テスト")).toBeInTheDocument();
    expect(screen.getByText("current@example.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
  });

  it("updates display name with trimmed value", async () => {
    vi.mocked(updateCurrentUser).mockResolvedValue({
      ...currentUser,
      display_name: "新しい表示名",
    });
    const user = userEvent.setup();
    renderPage(currentUser);

    const input = screen.getByDisplayValue("表示名テスト");
    await user.clear(input);
    await user.type(input, "  新しい表示名  ");
    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(updateCurrentUser).toHaveBeenCalledWith({ displayName: "新しい表示名" });
    expect(await screen.findByText("表示名を保存しました。")).toBeInTheDocument();
  });

  it("lets a user registered with Discord add an email address", () => {
    renderPage({ ...currentUser, email: null, discord_username: "maru" });
    expect(screen.getByText("未登録")).toBeVisible();
    expect(screen.getByText("@maru")).toBeVisible();
    expect(screen.getByLabelText("新しいメールアドレス")).toBeEnabled();
    // 最後のログイン手段は解除できない。
    expect(screen.getByRole("button", { name: "連携を解除" })).toBeDisabled();
    expect(screen.getByText(/先にメールアドレスを登録してください/)).toBeVisible();
  });

  it("sends a mail to link Discord without asking for a login", async () => {
    vi.mocked(requestDiscordLink).mockResolvedValue({});
    const user = userEvent.setup();
    renderPage(currentUser);
    await user.click(await screen.findByRole("button", { name: "連携する" }));
    const dialog = await screen.findByRole("dialog", {
      name: "確認メールを送信しました",
    });
    expect(dialog).toHaveTextContent(
      "登録済みのメールアドレスに送信されたリンクから、Discordアカウントの連携に進んでください。",
    );
    expect(screen.queryByRole("link", { name: "ログインする" })).toBeNull();
    await user.click(within(dialog).getByText("閉じる"));
    await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
  });

  it("shows why the mail for linking Discord was not sent", async () => {
    vi.mocked(requestDiscordLink).mockRejectedValue(
      new ApiError(422, "確認メールを送信できませんでした。"),
    );
    const user = userEvent.setup();
    renderPage(currentUser);
    await user.click(await screen.findByRole("button", { name: "連携する" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "確認メールを送信できませんでした。",
    );
  });

  it("asks for a fresh login before unlinking Discord", async () => {
    vi.mocked(unlinkDiscord).mockRejectedValue(
      new ApiError(403, "もう一度", [], "reauthentication_required"),
    );
    const user = userEvent.setup();
    renderPage({ ...currentUser, discord_username: "maru" });
    await user.click(screen.getByRole("button", { name: "連携を解除" }));
    await user.click(screen.getByRole("button", { name: "解除する" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Discordの連携を解除するには、もう一度ログインしてください",
    );
  });

  it("unlinks Discord only after a confirmation", async () => {
    vi.mocked(unlinkDiscord).mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderPage({ ...currentUser, discord_username: "maru" });
    await user.click(screen.getByRole("button", { name: "連携を解除" }));
    expect(unlinkDiscord).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "解除する" }));
    expect(await screen.findByText("Discordの連携を解除しました。")).toBeVisible();
  });

  it("does not offer linking while Discord is not configured", async () => {
    vi.mocked(fetchDiscordAvailability).mockResolvedValue(false);
    renderPage(currentUser);
    await waitFor(() => expect(fetchDiscordAvailability).toHaveBeenCalled());
    expect(screen.queryByText("Discord連携")).not.toBeInTheDocument();
  });

  it("asks for a fresh login before changing the email address", async () => {
    vi.mocked(requestEmailChange).mockRejectedValue(
      new ApiError(
        403,
        "もう一度ログインしてください",
        [],
        "reauthentication_required",
      ),
    );
    const user = userEvent.setup();
    renderPage(currentUser);
    await user.type(screen.getByLabelText("新しいメールアドレス"), "new@example.com");
    await user.click(screen.getByRole("button", { name: "確認メールを送信" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "もう一度ログインしてください",
    );
    expect(screen.getByRole("link", { name: "ログインする" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("shows pending email state and can resend or cancel", async () => {
    vi.mocked(requestEmailChange).mockResolvedValue({ message: "ok" });
    vi.mocked(cancelEmailChange).mockResolvedValue({ message: "ok" });
    const user = userEvent.setup();
    renderPage({ ...currentUser, pending_email: "new@example.com" });

    expect(screen.getByText("new@example.com")).toBeInTheDocument();
    expect(screen.getByText("確認待ち")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "再送" }));
    expect(requestEmailChange).toHaveBeenCalledWith("new@example.com");

    await user.click(screen.getByRole("button", { name: "申請取消" }));
    expect(cancelEmailChange).toHaveBeenCalled();
  });

  it("requests email change from input", async () => {
    vi.mocked(requestEmailChange).mockResolvedValue({
      message: "ok",
      pending_email: "new@example.com",
    });
    const user = userEvent.setup();
    renderPage(currentUser);

    await user.type(screen.getByLabelText("新しいメールアドレス"), "new@example.com");
    await user.click(screen.getByRole("button", { name: "確認メールを送信" }));

    expect(requestEmailChange).toHaveBeenCalledWith("new@example.com");
    expect(await screen.findByText("確認メールを送信しました。")).toBeInTheDocument();
  });
});

function renderPage(user: CurrentUser) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthContext.Provider
          value={{
            user,
            status: "authenticated",
            error: null,
            isLoading: false,
            isAuthenticated: true,
            retryAuthCheck: vi.fn(),
          }}
        >
          <MemoryRouter>
            <UserSettingsPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}
