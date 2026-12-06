import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { ToastProvider } from "../components/ToastProvider";
import { AppLayout } from "./AppLayout";

describe("AppLayout organization navigation", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-color-mode");
    document.documentElement.style.colorScheme = "";
  });

  it("shows organization switcher and navigates to selected organization drive", () => {
    renderLayout();

    fireEvent.change(screen.getByLabelText("組織を切り替え"), {
      target: { value: "2" },
    });

    expect(screen.getByTestId("location")).toHaveTextContent("/organizations/2/drive");
    expect(screen.getByText("新しい組織に参加")).toHaveAttribute(
      "href",
      "/organizations/join",
    );
  });

  it("keeps a long organization name in the flexible mobile header area", () => {
    renderLayout({
      user: authUser({
        memberships: [
          {
            organization: {
              id: 1,
              name: "映像制作部と共同研究プロジェクトの非常に長いOrganization名",
            },
            role: "organization_admin",
            status: "active",
          },
        ],
      }),
    });

    const switcher = screen.getByLabelText("組織を切り替え");
    expect(switcher).toHaveClass("organization-switcher");
    expect(switcher).toHaveValue("1");
    expect(screen.getByText("Mitsubachi Drive")).toHaveClass("brand-name");
  });

  it("drops the previous folder id when switching organizations", () => {
    renderLayout({ initialEntry: "/organizations/1/drive/folder/99" });

    fireEvent.change(screen.getByLabelText("組織を切り替え"), {
      target: { value: "2" },
    });

    expect(screen.getByTestId("location")).toHaveTextContent("/organizations/2/drive");
    expect(screen.getByTestId("location")).not.toHaveTextContent("folder/99");
    expect(localStorage.getItem("mitsubachi.currentOrganizationId")).toBe("2");
  });

  it("opens AI material management alongside the current folder only in an eligible organization", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        const allowed = url.endsWith("/organizations/1/feature_flags");
        return Promise.resolve(
          Response.json({
            data: {
              flags: { ai_material_management: allowed },
              ai_materials: {
                view: allowed,
                upload: allowed,
                split: false,
                analyze: false,
                search: false,
              },
            },
          }),
        );
      }),
    );
    try {
      renderLayout({ initialEntry: "/organizations/1/drive/folder/99?q=audio" });
      const tab = await screen.findByRole("button", { name: "AI素材管理" });
      fireEvent.click(tab);
      expect(tab).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/organizations/1/drive/folder/99?q=audio&audio=1",
      );
      fireEvent.click(tab);
      expect(tab).toHaveAttribute("aria-expanded", "false");
      expect(screen.getByTestId("location").textContent).toEqual(
        "/organizations/1/drive/folder/99?q=audio",
      );
      fireEvent.change(screen.getByLabelText("組織を切り替え"), {
        target: { value: "2" },
      });
      await waitFor(() => {
        expect(
          screen.queryByRole("button", { name: "AI素材管理" }),
        ).not.toBeInTheDocument();
      });
      expect(screen.getByRole("link", { name: "共有ドライブ" })).toHaveAttribute(
        "href",
        "/organizations/2/drive",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("offers the AI entry in an enabled organization even without member operations", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          Response.json({
            data: {
              flags: { ai_material_management: true },
              ai_materials: {
                view: false,
                upload: false,
                split: false,
                analyze: false,
                search: false,
              },
            },
          }),
        ),
      ),
    );
    try {
      renderLayout({ user: authUser({ role: "system_admin" }) });
      fireEvent.click(await screen.findByRole("button", { name: "AI素材管理" }));
      expect(screen.getByTestId("location")).toHaveTextContent("?audio=1");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows organization management only for the current managed organization", () => {
    const { unmount } = renderLayout();

    expect(screen.getByRole("link", { name: /組織管理/ })).toHaveAttribute(
      "href",
      "/organizations/1/admin/dashboard",
    );

    unmount();
    renderLayout({ initialEntry: "/organizations/2/drive" });

    expect(screen.queryByRole("link", { name: /組織管理/ })).not.toBeInTheDocument();
  });

  it("shows system management only to system admins", () => {
    renderLayout({ user: authUser({ role: "system_admin" }) });

    expect(screen.getByText("システム管理")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "組織" })).toHaveAttribute(
      "href",
      "/system-admin/organizations",
    );
    expect(screen.getByRole("link", { name: "操作履歴" })).toHaveAttribute(
      "href",
      "/system-admin/operation-logs",
    );
  });

  it("keeps the managed organization selected when a system admin is not a member", () => {
    const { unmount } = renderLayout({
      initialEntry: "/organizations/13/drive",
      user: authUser({ role: "system_admin" }),
    });
    expect(screen.getByLabelText("組織を切り替え")).toHaveValue("13");
    expect(screen.getByRole("link", { name: "共有ドライブ" })).toHaveAttribute(
      "href",
      "/organizations/13/drive",
    );
    expect(localStorage.getItem("mitsubachi.currentOrganizationId")).toBe("13");
    unmount();
  });

  it("toggles and persists the color mode", () => {
    renderLayout();

    const toggle = screen.getByRole("button", { name: "黒モードへ切り替え" });
    fireEvent.click(toggle);

    expect(document.documentElement.dataset.colorMode).toBe("dark");
    expect(localStorage.getItem("mitsubachi.colorMode")).toBe("dark");
    expect(screen.getByRole("button", { name: "白モードへ切り替え" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

function renderLayout({
  initialEntry = "/organizations/1/drive",
  user = authUser(),
}: {
  initialEntry?: string;
  user?: AuthContextValue["user"];
} = {}) {
  return render(renderLayoutElement({ initialEntry, user }));
}

function renderLayoutElement({
  initialEntry = "/organizations/1/drive",
  user = authUser(),
}: {
  initialEntry?: string;
  user?: AuthContextValue["user"];
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthContext.Provider value={authValue(user)}>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route element={<AppLayout />}>
                <Route
                  path="/organizations/:organizationId/drive"
                  element={<LocationProbe />}
                />
                <Route
                  path="/organizations/:organizationId/drive/folder/:folderId"
                  element={<LocationProbe />}
                />
              </Route>
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

function authValue(user: AuthContextValue["user"] = authUser()): AuthContextValue {
  return {
    status: "authenticated",
    user,
    error: null,
    isLoading: false,
    isAuthenticated: true,
    retryAuthCheck: vi.fn(),
  };
}

function authUser(
  overrides: Partial<NonNullable<AuthContextValue["user"]>> = {},
): NonNullable<AuthContextValue["user"]> {
  return {
    id: 1,
    email: "user@example.com",
    name: "User",
    display_name: "丸山",
    role: "member",
    suspended: false,
    organization: { id: 1, name: "映像制作部" },
    memberships: [
      {
        organization: { id: 1, name: "映像制作部" },
        role: "organization_admin",
        status: "active",
      },
      {
        organization: { id: 2, name: "大学プロジェクト" },
        role: "member",
        status: "active",
      },
    ],
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return (
    <div data-testid="location">
      {location.pathname}
      {location.search}
    </div>
  );
}
