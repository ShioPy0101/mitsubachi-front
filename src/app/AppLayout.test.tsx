import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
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

    fireEvent.change(screen.getByLabelText("Organizationを切り替え"), {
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

    const switcher = screen.getByLabelText("Organizationを切り替え");
    expect(switcher).toHaveClass("organization-switcher");
    expect(switcher).toHaveValue("1");
    expect(screen.getByText("Mitsubachi Drive")).toHaveClass("brand-name");
  });

  it("drops the previous folder id when switching organizations", () => {
    renderLayout({ initialEntry: "/organizations/1/drive/folder/99" });

    fireEvent.change(screen.getByLabelText("Organizationを切り替え"), {
      target: { value: "2" },
    });

    expect(screen.getByTestId("location")).toHaveTextContent("/organizations/2/drive");
    expect(screen.getByTestId("location")).not.toHaveTextContent("folder/99");
    expect(localStorage.getItem("mitsubachi.currentOrganizationId")).toBe("2");
  });

  it("offers organization management alongside Drive to an organization administrator", () => {
    renderLayout();

    expect(screen.getByRole("link", { name: "グループ" })).toHaveAttribute(
      "href",
      "/organizations/1/settings/group",
    );
    expect(screen.getByRole("link", { name: "組織管理" })).toHaveAttribute(
      "href",
      "/organization-management/organizations/1",
    );
    expect(
      screen.queryByRole("link", { name: "システム管理" }),
    ).not.toBeInTheDocument();
  });

  it("does not link to another organization's management when Drive is switched", () => {
    renderLayout({ initialEntry: "/organizations/2/drive" });

    expect(screen.queryByRole("link", { name: "組織管理" })).not.toBeInTheDocument();
  });

  it("links to the system console independently of Drive membership", () => {
    renderLayout({ user: authUser({ system_admin: true, memberships: [] }) });

    expect(screen.queryByRole("link", { name: "組織管理" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "システム管理" })).toHaveAttribute(
      "href",
      "/system-admin/dashboard",
    );
  });

  it.each([
    { batch: true, shown: true },
    { batch: false, shown: false },
  ])("shows the batch page only where it is allowed ($batch)", ({ batch, shown }) => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["organization-audio-preferences", 1, 1], {
      enabled: true,
      audio_organizing: { detection: "silence", transcription: "cloud", gemini: true },
      processing_modes: { drive: true, batch },
    });
    renderLayout({ queryClient });

    const link = screen.queryByRole("link", { name: "AI一括処理" });
    if (shown) expect(link).toHaveAttribute("href", "/organizations/1/ai-batch");
    else expect(link).not.toBeInTheDocument();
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
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
}: {
  initialEntry?: string;
  user?: AuthContextValue["user"];
  queryClient?: QueryClient;
} = {}) {
  return render(renderLayoutElement({ initialEntry, user, queryClient }));
}

function renderLayoutElement({
  initialEntry = "/organizations/1/drive",
  user = authUser(),
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
}: {
  initialEntry?: string;
  user?: AuthContextValue["user"];
  queryClient?: QueryClient;
} = {}) {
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
  return <div data-testid="location">{location.pathname}</div>;
}
