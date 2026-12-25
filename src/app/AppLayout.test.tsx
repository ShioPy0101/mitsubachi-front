import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { ToastProvider } from "../components/ToastProvider";
import { useSidebarUpload } from "../drive/sidebarUpload";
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

    const link = screen.queryByRole("link", { name: "素材整理AI" });
    if (!shown) {
      expect(link).not.toBeInTheDocument();
      return;
    }
    expect(link).toHaveAttribute("href", "/organizations/1/ai-batch");
    // 新規アップロードのすぐ下に、同じ様式で並べる。
    const upload = screen.getByRole("button", { name: "新規アップロード" });
    expect(upload.nextElementSibling).toBe(link);
    expect(link).toHaveClass("nav-create");
  });

  const uploadInput = () => screen.getByLabelText("アップロードするファイル");
  const chooseFiles = () =>
    fireEvent.change(uploadInput(), { target: { files: [new File(["a"], "a.txt")] } });

  it.each([
    ["/organizations/2/drive", "/organizations/2/drive", null],
    ["/organizations/2/drive/folder/99", "/organizations/2/drive/folder/99", 99],
    ["/organizations/2/ai-batch", "/organizations/2/drive", null],
    ["/organizations/2/trash", "/organizations/2/drive", null],
    // 組織が URL に無い画面では、選択中の組織を使う。
    ["/settings/user", "/organizations/1/drive", null],
  ])("uploads from %s to %s", (initialEntry, path, folderId) => {
    renderLayout({ initialEntry });
    const open = vi.spyOn(HTMLInputElement.prototype, "click");
    fireEvent.click(screen.getByRole("button", { name: "新規アップロード" }));
    expect(open.mock.contexts[0]).toBe(uploadInput());
    open.mockRestore();
    // 選ぶのをやめても、今の画面から離れない。
    expect(screen.getByTestId("location")).toHaveTextContent(initialEntry);

    chooseFiles();
    expect(screen.getByTestId("location").textContent).toBe(path);
    expect(screen.getByTestId("upload")).toHaveTextContent(
      JSON.stringify({
        organizationId: Number(path.split("/")[2]),
        folderId,
        files: ["a.txt"],
      }),
    );
  });

  it("keeps the file chooser available after the mobile menu closes", () => {
    renderLayout();
    fireEvent.click(screen.getByRole("button", { name: "メニューを開く" }));
    const menu = screen.getByRole("complementary", { name: "モバイルメニュー" });
    fireEvent.click(within(menu).getByRole("button", { name: "新規アップロード" }));
    expect(menu).not.toBeInTheDocument();
    chooseFiles();
    expect(screen.getByTestId("upload")).toHaveTextContent("a.txt");
  });

  it("offers no upload to a user who belongs to no organization", () => {
    renderLayout({ user: authUser({ memberships: [] }) });
    expect(screen.queryByRole("button", { name: "新規アップロード" })).toBeNull();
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
                <Route path="*" element={<LocationProbe />} />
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
  const { sidebarUpload } = useSidebarUpload();
  return (
    <>
      <div data-testid="location">{location.pathname}</div>
      <div data-testid="upload">
        {sidebarUpload &&
          JSON.stringify({
            ...sidebarUpload,
            files: sidebarUpload.files.map(({ name }) => name),
          })}
      </div>
    </>
  );
}
