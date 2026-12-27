import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { ApiError, ApiNetworkError } from "../api/errors";
import { checkDiscordLink, startDiscordLinking } from "./discordApi";
import { DiscordLinkPage } from "./DiscordLinkPage";

vi.mock("./discordApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./discordApi")>()),
  checkDiscordLink: vi.fn(),
  startDiscordLinking: vi.fn(),
}));

const invalidMessage =
  "このリンクは無効です。設定画面から再度連携操作を行ってください。";
const assign = vi.fn();

beforeEach(() => {
  assign.mockReset();
  vi.stubGlobal("location", {
    ...window.location,
    search: "",
    pathname: "/settings/discord-link",
    assign,
  });
  vi.mocked(checkDiscordLink)
    .mockReset()
    .mockResolvedValue({ email: "me@example.com" });
  vi.mocked(startDiscordLinking).mockReset();
});

it("開いただけでは連携を始めず、ボタンを押すと Discord へ進む", async () => {
  vi.mocked(startDiscordLinking).mockResolvedValue("https://discord.com/authorize");
  renderAt("?token=secret");
  expect(await screen.findByText("me@example.com")).toBeVisible();
  expect(
    screen.getByRole("heading", { name: "Discordアカウントの連携" }),
  ).toBeVisible();
  expect(checkDiscordLink).toHaveBeenCalledWith("secret", expect.any(AbortSignal));
  expect(startDiscordLinking).not.toHaveBeenCalled();

  const button = screen.getByRole("button", { name: "Discordと連携する" });
  await userEvent.click(button);
  await waitFor(() =>
    expect(assign).toHaveBeenCalledWith("https://discord.com/authorize"),
  );
  expect(startDiscordLinking).toHaveBeenCalledExactlyOnceWith("secret");
  expect(button).toBeDisabled();
});

it("無効なリンクでは、設定の画面からやり直すよう案内する", async () => {
  vi.mocked(checkDiscordLink).mockRejectedValue(
    new ApiError(410, invalidMessage, [], "discord_link_invalid"),
  );
  renderAt("?token=used");
  expect(await screen.findByRole("alert")).toHaveTextContent(invalidMessage);
  expect(screen.getByRole("link")).toHaveAttribute("href", "/settings/user");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("トークンの無い URL は、サーバーに問い合わせずに断る", () => {
  renderAt("");
  expect(screen.getByRole("alert")).toHaveTextContent(invalidMessage);
  expect(checkDiscordLink).not.toHaveBeenCalled();
});

it("表示した後に期限が切れたら、押したときに無効だと示す", async () => {
  vi.mocked(startDiscordLinking).mockRejectedValue(new ApiError(410, invalidMessage));
  renderAt("?token=expired");
  await userEvent.click(
    await screen.findByRole("button", { name: "Discordと連携する" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(invalidMessage);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("通信に失敗したときは、押し直せるようにする", async () => {
  vi.mocked(startDiscordLinking).mockRejectedValue(new ApiNetworkError("/", null));
  renderAt("?token=secret");
  const button = await screen.findByRole("button", { name: "Discordと連携する" });
  await userEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("接続できません");
  expect(button).toBeEnabled();
});

it("ログインしていないブラウザでは、ログイン画面ではなく元のブラウザを案内する", async () => {
  vi.mocked(checkDiscordLink).mockRejectedValue(new ApiError(401, "ログインが必要"));
  renderAt("?token=secret");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "連携操作を行ったブラウザでリンクを開いてください。",
  );
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

function renderAt(query: string) {
  render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[`/settings/discord-link${query}`]}>
          <DiscordLinkPage />
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
}
