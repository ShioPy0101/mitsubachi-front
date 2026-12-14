import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ToastProvider } from "../components/ToastProvider";
import { LoginPage } from "./LoginPage";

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
});
