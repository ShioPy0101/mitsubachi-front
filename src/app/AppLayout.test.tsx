import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useOutletContext,
} from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AudioRunOutlet } from "../aiMaterials/audioRunSettings";
import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { ToastProvider } from "../components/ToastProvider";
import { driveKeys } from "../drive/api";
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

  it("keeps audio organizing out of the Drive navigation", () => {
    renderLayout({ initialEntry: "/organizations/1/drive/folder/99" });
    expect(screen.queryByText("AI素材管理")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "新規アップロード" })).toBeInTheDocument();
  });

  it("opens audio settings below the upload button and keeps upload on the primary action", () => {
    renderLayout({
      seed: (client) => {
        client.setQueryData(["organization-audio-preferences", 1, 1], {
          ai_materials: { upload: true },
          audio_organizing: {
            detection: "silence",
            transcription: "browser",
            gemini: true,
          },
        });
        const folder = {
          id: 51,
          name: "整理先",
          item_type: "directory",
          parent_id: null,
        };
        client.setQueryData(driveKeys.list(1, null), [folder]);
        client.setQueryData(driveKeys.list(1, 51), []);
        client.setQueryData(driveKeys.detail(1, 51), folder);
      },
    });

    const navigation = screen.getByRole("navigation", { name: "メインナビゲーション" });
    const upload = within(navigation).getByRole("link", { name: "AI素材アップロード" });
    const chevron = within(navigation).getByRole("button", {
      name: "AI素材整理の設定",
    });
    const splitButton = upload.parentElement!;
    expect(splitButton).toContainElement(chevron);
    vi.spyOn(splitButton, "getBoundingClientRect").mockReturnValue(
      new DOMRect(24, 80, 216, 40),
    );
    vi.spyOn(chevron, "getBoundingClientRect").mockReturnValue(
      new DOMRect(200, 80, 40, 40),
    );
    expect(chevron).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(chevron);
    expect(chevron).toHaveAttribute("aria-expanded", "true");
    const menu = screen.getByRole("group", { name: "AI素材整理の設定" });
    expect(menu).toHaveStyle({ left: "24px", top: "126px" });
    expect(chevron).toHaveAttribute("aria-controls", menu.id);
    const settings = within(menu).getByRole("group", {
      name: "AI素材整理の実行設定",
    });
    expect(within(settings).getByLabelText("処理範囲")).toHaveValue("full");
    expect(within(settings).getByLabelText("実行方式")).toHaveValue("standard");
    expect(
      within(settings).queryByRole("option", { name: "サーバー" }),
    ).not.toBeInTheDocument();
    fireEvent.change(within(settings).getByLabelText("文字起こしモデル"), {
      target: { value: "small" },
    });
    fireEvent.change(within(settings).getByLabelText("生成先"), {
      target: { value: "auto" },
    });
    const picker = within(settings).getByRole("group", { name: "振り分けの起点" });
    expect(
      within(picker).getByRole("button", { name: "このフォルダを選択" }),
    ).toBeDisabled();
    fireEvent.change(within(picker).getByLabelText("下の階層へ移動"), {
      target: { value: "51" },
    });
    fireEvent.click(within(picker).getByRole("button", { name: "このフォルダを選択" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent(
      /^\/organizations\/1\/drive$/,
    );
    expect(screen.getByTestId("location")).toHaveAttribute(
      "data-audio-run",
      "small:51",
    );
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(chevron).toHaveAttribute("aria-expanded", "false");
    expect(chevron).toHaveFocus();
    expect(screen.queryByLabelText("処理範囲")).not.toBeInTheDocument();
    fireEvent.click(chevron);
    expect(screen.getByRole("button", { name: "整理先" })).toBeVisible();
    fireEvent.pointerDown(screen.getByTestId("location"));
    expect(chevron).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(upload);
    expect(screen.getByTestId("location")).toHaveTextContent(
      "/organizations/1/drive?audioUpload=1",
    );
  });

  it("keeps the sidebar settings limited to the selected tenant", () => {
    renderLayout({
      seed: (client) => {
        client.setQueryData(["organization-audio-preferences", 1, 1], {
          ai_materials: { upload: true },
          audio_organizing: {
            detection: "silence",
            transcription: "cloud",
            gemini: false,
          },
        });
        client.setQueryData(["organization-audio-preferences", 1, 2], {
          ai_materials: { upload: false },
          audio_organizing: null,
        });
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "AI素材整理の設定" }));
    const settings = screen.getByRole("group", { name: "AI素材整理の実行設定" });
    expect(within(settings).getByText(/実行方式.*サーバー/)).toBeVisible();
    expect(
      within(settings).queryByLabelText("文字起こしモデル"),
    ).not.toBeInTheDocument();
    expect(
      within(settings).queryByRole("option", { name: "AIによる自動振り分け" }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("組織を切り替え"), {
      target: { value: "2" },
    });
    expect(
      screen.queryByRole("button", { name: "AI素材整理の設定" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "新規アップロード" })).toBeVisible();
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
  seed,
}: {
  initialEntry?: string;
  user?: AuthContextValue["user"];
  seed?: (client: QueryClient) => void;
} = {}) {
  return render(renderLayoutElement({ initialEntry, user, seed }));
}

function renderLayoutElement({
  initialEntry = "/organizations/1/drive",
  user = authUser(),
  seed,
}: {
  initialEntry?: string;
  user?: AuthContextValue["user"];
  seed?: (client: QueryClient) => void;
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  seed?.(queryClient);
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
  const { saved } = useOutletContext<AudioRunOutlet>();
  return (
    <div
      data-testid="location"
      data-audio-run={saved && `${saved.model}:${saved.folderId}`}
    >
      {location.pathname}
      {location.search}
    </div>
  );
}
