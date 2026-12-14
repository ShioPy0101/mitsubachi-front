import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../components/ToastProvider";
import { LoginPage } from "./LoginPage";
import { checkRegistrationInvitation, registerByInvite } from "./api";

vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  checkRegistrationInvitation: vi.fn(),
  registerByInvite: vi.fn(),
}));

function renderAuth(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/sign-in", element: <LoginPage key="sign-in" mode="login" /> },
      { path: "/sign-up", element: <LoginPage key="sign-up" mode="register" /> },
    ],
    { initialEntries: [path] },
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

describe("authentication routes", () => {
  beforeEach(() => {
    vi.mocked(checkRegistrationInvitation).mockReset();
    vi.mocked(registerByInvite).mockReset();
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
    const submit = screen.getByRole("button", { name: "メールを送信" });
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
