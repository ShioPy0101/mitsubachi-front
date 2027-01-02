import "fake-indexeddb/auto";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { API_BASE_URL } from "../api/client";
import { enableOfflineTranscripts } from "../offline/offlineTranscripts";
import { clearAll, putEntry, putOrganization } from "../offline/store";
import { AuthProvider } from "./AuthProvider";
import { RequireAuth } from "./RequireAuth";

describe("RequireAuth", () => {
  it("shows protected content when /api/v1/me returns 200", async () => {
    mockMe(jsonResponse({ data: currentUser() }));

    renderProtectedRoute();

    expect(await screen.findByText("Protected content")).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(`${API_BASE_URL}/api/v1/me`);
    expect(vi.mocked(fetch).mock.calls[0][1]).toMatchObject({
      credentials: "include",
    });
  });

  it("通信できないと接続の確認を案内し、つながったら自動で続きを表示する", async () => {
    const fetchMock = vi.fn(() => Promise.reject(new TypeError("offline")));
    vi.stubGlobal("fetch", fetchMock);
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderProtectedRoute();
    expect(
      await screen.findByRole("heading", {
        name: "インターネットに接続されていません",
      }),
    ).toBeInTheDocument();

    onLine.mockReturnValue(true);
    mockMe(jsonResponse({ data: currentUser() }));
    act(() => void window.dispatchEvent(new Event("online")));
    expect(await screen.findByText("Protected content")).toBeInTheDocument();
  });

  it("通信できないときは、保存済みの文字起こしを読め、操作は出さない", async () => {
    enableOfflineTranscripts(1);
    await putOrganization({
      userId: 1,
      organizationId: 1,
      name: "制作部",
      checkedAt: Date.now(),
    });
    await putEntry(
      {
        userId: 1,
        organizationId: 1,
        itemId: 5,
        name: "取材.mp3",
        version: "a",
        bytes: 1,
        viewedAt: 1,
      },
      {
        drive_item_id: 5,
        version: "a",
        name: "取材.mp3",
        summary: "駅の取材",
        materials: [],
        sentences: [{ start_ms: 1000, end_ms: 2000, text: "到着です。" }],
      },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("offline"))),
    );
    renderProtectedRoute();
    expect(await screen.findByRole("heading", { name: "制作部" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "取材.mp3" }));
    expect(await screen.findByText("到着です。")).toBeVisible();
    expect(screen.getByText("駅の取材")).toBeVisible();
    expect(screen.getAllByRole("button").map(({ textContent }) => textContent)).toEqual(
      ["再試行", "一覧へ戻る"],
    );
    await clearAll();
    localStorage.clear();
  });

  it("shows a session expired state when /api/v1/me returns 401", async () => {
    mockMe(jsonResponse({ error: "ログインが必要です。" }, 401));

    renderProtectedRoute();

    expect(
      await screen.findByRole("heading", {
        name: "セッションの有効期限が切れました",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("再度ログインしてください。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ログイン画面へ" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
    expect(screen.queryByRole("button", { name: "再試行" })).not.toBeInTheDocument();
    expect(screen.queryByText("Login page")).not.toBeInTheDocument();
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument();
  });

  it("shows an API connection error when fetch fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );

    renderProtectedRoute();

    expect(await screen.findByText("API接続を確認できません")).toBeInTheDocument();
    expect(screen.getByText(`${API_BASE_URL}/api/v1/me`)).toBeInTheDocument();
    expect(screen.getByText("network")).toBeInTheDocument();
    expect(screen.queryByText("Login page")).not.toBeInTheDocument();
  });

  it("does not treat 500 as unauthenticated", async () => {
    mockMe(jsonResponse({ error: "Service unavailable" }, 500));

    renderProtectedRoute();

    expect(await screen.findByText("API接続を確認できません")).toBeInTheDocument();
    expect(screen.getByText("500")).toBeInTheDocument();
    expect(screen.queryByText("Login page")).not.toBeInTheDocument();
  });

  it("does not loop requests under StrictMode remount checks", async () => {
    mockMe(jsonResponse({ data: currentUser() }));

    renderProtectedRoute({ strict: true });

    expect(await screen.findByText("Protected content")).toBeInTheDocument();
    await waitFor(() => {
      expect(vi.mocked(fetch).mock.calls.length).toBeLessThanOrEqual(2);
    });
  });

  it("allows system-only routes for system admins", async () => {
    mockMe(jsonResponse({ data: currentUser({ role: "system_admin" }) }));

    renderProtectedRoute({ system: true });

    expect(await screen.findByText("Protected content")).toBeInTheDocument();
  });

  it("rejects system-only routes for organization admins", async () => {
    mockMe(jsonResponse({ data: currentUser({ role: "organization_admin" }) }));

    renderProtectedRoute({ system: true });

    expect(await screen.findByText("Forbidden page")).toBeInTheDocument();
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument();
  });

  it("uses the server's global privilege even when the legacy role differs", async () => {
    mockMe(jsonResponse({ data: currentUser({ system_admin: true }) }));

    renderProtectedRoute({ system: true });

    expect(await screen.findByText("Protected content")).toBeInTheDocument();
  });

  it("respects an explicit denial even when the legacy role says system admin", async () => {
    mockMe(
      jsonResponse({
        data: currentUser({ role: "system_admin", system_admin: false }),
      }),
    );

    renderProtectedRoute({ system: true });

    expect(await screen.findByText("Forbidden page")).toBeInTheDocument();
  });
});

function renderProtectedRoute({
  strict = false,
  system = false,
}: {
  strict?: boolean;
  system?: boolean;
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  const ui = (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={["/drive"]}>
          <Routes>
            <Route element={<RequireAuth system={system} />}>
              <Route path="/drive" element={<div>Protected content</div>} />
            </Route>
            <Route path="/sign-in" element={<div>Login page</div>} />
            <Route path="/403" element={<div>Forbidden page</div>} />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );

  return render(strict ? <StrictMode>{ui}</StrictMode> : ui);
}

function mockMe(response: Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(response.clone())),
  );
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function currentUser({
  role = "member",
  system_admin,
}: { role?: string; system_admin?: boolean } = {}) {
  return {
    id: 1,
    organization_id: 7,
    organization_name: "Mitsubachi",
    email: "user@example.com",
    name: "User",
    role,
    system_admin,
  };
}
