import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { clearCsrfToken } from "../api/client";
import type { CurrentUser, Membership } from "../api/schemas";
import { AuthProvider } from "../auth/AuthProvider";
import { RequireAuth } from "../auth/RequireAuth";
import { ToastProvider } from "../components/ToastProvider";
import { organizationManagementKeys } from "./api";
import { organizationManagementHome, organizationManagementPath } from "./paths";
import { organizationManagementRoute } from "./routes";

const driveSelectionKey = "mitsubachi.currentOrganizationId";
const fixtureUser = {
  id: 4,
  email: "viewer@example.test",
  role: "member",
  system_admin: false,
  suspended: false,
  organization: null,
  memberships: [],
} satisfies CurrentUser;
const meta = { current_page: 1, per_page: 20, total_pages: 1, total_count: 1 };

afterEach(() => {
  localStorage.clear();
  clearCsrfToken();
  vi.unstubAllGlobals();
});

describe("組織管理のルーティング", () => {
  it.each(["member", "organization_admin"] as const)(
    "アカウントの旧ロール %s だけでは組織管理を開けない",
    async (role) => {
      const fetch = mockApi({
        ...fixtureUser,
        role,
        memberships: [membership(10, "member")],
      });
      renderRoute(`${organizationManagementPath(10)}/members`);
      expect(await screen.findByRole("heading", { name: "403" })).toBeInTheDocument();
      expect(fetch).toHaveBeenCalledTimes(1);
    },
  );

  it("停止中の所属と別組織への直接アクセスを拒否する", async () => {
    const fetch = mockApi({
      ...fixtureUser,
      memberships: [
        membership(10, "organization_admin"),
        membership(20, "organization_admin", "suspended"),
      ],
    });
    const { router } = renderRoute(`${organizationManagementPath(20)}/operation-logs`);
    expect(await screen.findByRole("heading", { name: "403" })).toBeInTheDocument();
    await act(() => router.navigate(organizationManagementPath(99)));
    expect(screen.getByRole("heading", { name: "403" })).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("選択中の Drive を維持して別組織の名前を変更できる", async () => {
    localStorage.setItem(driveSelectionKey, "10");
    const fetch = mockApi({
      ...fixtureUser,
      memberships: [membership(10, "member"), membership(20, "organization_admin")],
    });
    const user = userEvent.setup();
    renderRoute(organizationManagementPath(20));
    const input = await screen.findByRole("textbox", { name: "組織名" });
    await user.clear(input);
    await user.type(input, "更新後の組織");
    await user.click(screen.getByRole("button", { name: "名前を保存" }));
    expect(await screen.findByText("組織名を変更しました。")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("/organizations/20"),
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ organization: { name: "更新後の組織" } }),
      }),
    );
    expect(localStorage.getItem(driveSelectionKey)).toBe("10");
    expect(
      screen.queryByRole("link", { name: "システム管理" }),
    ).not.toBeInTheDocument();
  });

  it("未所属のシステム管理者は各組織を開けて、組織間でキャッシュを共有しない", async () => {
    mockApi({ ...fixtureUser, system_admin: true });
    const { router, queryClient } = renderRoute(
      `${organizationManagementPath(10)}/members`,
    );
    expect(await screen.findByText("メンバー10")).toBeInTheDocument();
    await act(() => router.navigate(`${organizationManagementPath(20)}/members`));
    expect(await screen.findByText("メンバー20")).toBeInTheDocument();
    expect(screen.queryByText("メンバー10")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "メンバー20" })).not.toBeInTheDocument();
    expect(
      queryClient.getQueriesData({
        queryKey: organizationManagementKeys.organization(4, 10),
      }),
    ).toHaveLength(2);
    expect(
      queryClient.getQueriesData({
        queryKey: organizationManagementKeys.organization(4, 20),
      }),
    ).toHaveLength(2);
    expect(localStorage.getItem(driveSelectionKey)).toBeNull();
  });

  it.each([
    ["組織管理者", { memberships: [membership(20, "organization_admin")] }],
    ["未所属のシステム管理者", { system_admin: true }],
  ])("%sは、管理していた組織のドライブへ戻る", async (_name, user) => {
    localStorage.setItem(driveSelectionKey, "10");
    mockApi({ ...fixtureUser, ...user });
    renderRoute(organizationManagementPath(20));
    expect(await screen.findByRole("link", { name: "ドライブへ戻る" })).toHaveAttribute(
      "href",
      "/organizations/20/drive",
    );
  });

  it.each<{
    name: string;
    user: Partial<CurrentUser>;
    to: string;
    selected?: string | null;
  }>([
    {
      name: "選択中の組織の管理者",
      user: {
        memberships: [
          membership(10, "organization_admin"),
          membership(20, "organization_admin"),
        ],
      },
      to: organizationManagementPath(20),
    },
    {
      name: "選択中の組織に所属するシステム管理者",
      user: { system_admin: true, memberships: [membership(20, "member")] },
      to: organizationManagementPath(20),
    },
    {
      name: "選択中の組織に所属しないシステム管理者",
      user: { system_admin: true },
      to: organizationManagementPath(20),
    },
    {
      name: "まだ組織を開いていないシステム管理者",
      selected: null,
      user: { system_admin: true },
      to: "/system-admin/organizations",
    },
    {
      name: "選択していない組織だけの管理者",
      user: {
        memberships: [membership(10, "organization_admin"), membership(20, "member")],
      },
      to: "/",
    },
    {
      name: "管理者として有効な所属がない利用者",
      user: {
        memberships: [
          membership(10, "organization_admin", "suspended"),
          membership(20, "member"),
        ],
      },
      to: "/403",
    },
  ])("旧一覧 URL を開いた$nameを $to へ送る", async ({ user, to, selected = "20" }) => {
    if (selected) localStorage.setItem(driveSelectionKey, selected);
    const fetch = mockApi({ ...fixtureUser, ...user });
    const { router } = renderRoute(organizationManagementHome);
    await waitFor(() => expect(router.state.location.pathname).toBe(to));
    // 廃止した一覧 API は呼ばない。
    expect(
      fetch.mock.calls.filter(([url]) =>
        url.split("?")[0].endsWith("/organization_management/organizations"),
      ),
    ).toHaveLength(0);
  });
});

function membership(
  id: number,
  role: Membership["role"],
  status: Membership["status"] = "active",
): Membership {
  return { organization: { id, name: `組織${id}` }, role, status };
}

function mockApi(user: CurrentUser) {
  let newName: string | undefined;
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    const path = new URL(url, window.location.origin).pathname;
    if (path === "/api/v1/me") return json({ data: user });
    if (path === "/api/v1/csrf_token") return json({ csrf_token: "csrf" });
    const id = Number(path.split("/")[5]);
    if (path.endsWith("/members")) {
      return json({
        data: [
          {
            id,
            display_name: `メンバー${id}`,
            role: "member",
            status: "active",
            joined_at: null,
          },
        ],
        meta,
      });
    }
    if (init?.method === "PATCH") newName = "更新後の組織";
    return json({ data: { id, name: newName ?? `組織${id}`, description: null } });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function json(body: unknown) {
  return Promise.resolve(Response.json(body));
}

function renderRoute(initialEntry: string) {
  const router = createMemoryRouter(
    [
      { element: <RequireAuth />, children: [organizationManagementRoute] },
      { path: "/403", element: <h1>403</h1> },
      { path: "/", element: <h1>ドライブ</h1> },
      { path: "/system-admin/organizations", element: <h1>システム管理の組織一覧</h1> },
    ],
    { initialEntries: [initialEntry] },
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { router, queryClient };
}
