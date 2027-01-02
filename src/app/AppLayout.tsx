import {
  Building2,
  HardDrive,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  Shield,
  Sparkles,
  Sun,
  Tags,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import {
  canStartOrganizing,
  useAudioPreferences,
} from "../aiMaterials/audioPreferences";
import { clearCsrfToken } from "../api/client";
import { authKeys, logout } from "../auth/api";
import { canManageOrganization, canUseSystemAdmin } from "../auth/permissions";
import { useAuth } from "../auth/useAuth";
import { BrandMark } from "../components/BrandMark";
import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import { Modal } from "../components/Modal";
import { useToast } from "../components/ToastProvider";
import {
  rememberOrganization,
  selectedOrganizationIdFor,
} from "../drive/organizationSelection";
import { discardOfflineTranscripts } from "../offline/offlineTranscripts";
import {
  OfflineTranscripts,
  useReadableTranscripts,
} from "../offline/OfflineTranscripts";
import { useOfflineSync, useOnline } from "../offline/useOfflineTranscripts";
import { useSelectedOrganization } from "../organization/useSelectedOrganization";
import { organizationManagementPath } from "../organizationManagement/paths";
import {
  pausePushNotifications,
  syncPushNotifications,
} from "../pwa/pushNotifications";
import { SidebarStorageUsage } from "../storage/SidebarStorageUsage";
import {
  applyColorMode,
  getInitialColorMode,
  persistColorMode,
  type ColorMode,
} from "./colorMode";

export function AppLayout() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [switchingOrganizationId, setSwitchingOrganizationId] = useState<number | null>(
    null,
  );
  const [colorMode, setColorMode] = useState<ColorMode>(() => getInitialColorMode());
  const auth = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const selectedOrganizationId = selectedOrganizationIdFor(
    location.pathname,
    auth.user,
  );
  const { membership: selectedMembership, outside: outsideOrganization } =
    useSelectedOrganization(selectedOrganizationId, auth.user);
  // 切り替えが終わったら忘れる。残すと、ブラウザの「戻る」で元の組織に戻ったときに切り替え中のままになる。
  if (
    switchingOrganizationId !== null &&
    switchingOrganizationId === selectedOrganizationId
  )
    setSwitchingOrganizationId(null);
  const isSwitchingOrganization =
    switchingOrganizationId !== null &&
    switchingOrganizationId !== selectedOrganizationId;
  const activeMemberships =
    auth.user?.memberships.filter((membership) => membership.status === "active") ?? [];
  // 実在を確かめられた組織だけを記憶し、間違った URL を次に開く組織にしない。
  const confirmedOrganizationId =
    selectedMembership?.organization.id ??
    (outsideOrganization?.name === undefined ? undefined : outsideOrganization.id);
  const logoutMutation = useMutation({
    mutationFn: async () => {
      // ログアウトした端末に、前の利用者への通知を届けない。同じ利用者がログインすると戻す。
      await pausePushNotifications();
      await discardOfflineTranscripts();
      return logout();
    },
    onSettled: async () => {
      clearCsrfToken();
      queryClient.removeQueries({ queryKey: authKeys.me });
      await queryClient.invalidateQueries();
      void navigate("/sign-in", { replace: true });
    },
    onError: () => {
      toast.show({ tone: "danger", message: "ログアウトに失敗しました。" });
    },
  });

  const userId = auth.user?.id;
  useEffect(() => {
    if (userId !== undefined) void syncPushNotifications(userId);
  }, [userId]);

  useOfflineSync(auth.user);

  useEffect(() => {
    applyColorMode(colorMode);
    persistColorMode(colorMode);
  }, [colorMode]);

  useEffect(() => {
    if (confirmedOrganizationId !== undefined)
      rememberOrganization(confirmedOrganizationId);
  }, [confirmedOrganizationId]);

  const nextColorMode = colorMode === "light" ? "dark" : "light";
  const colorModeLabel =
    colorMode === "light" ? "黒モードへ切り替え" : "白モードへ切り替え";

  return (
    <div className="app-shell">
      <header className="app-header">
        <IconButton
          className="mobile-only"
          label="メニューを開く"
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen(true)}
        >
          <Menu size={20} aria-hidden="true" />
        </IconButton>
        <div className="app-brand">
          <BrandMark />
          <span className="brand-name">Mitsubachi Drive</span>
        </div>
        <div className="header-user">
          {activeMemberships.length || outsideOrganization ? (
            <select
              className="organization-switcher"
              aria-label="Organizationを切り替え"
              value={selectedOrganizationId ?? ""}
              disabled={isSwitchingOrganization}
              onChange={(event) => {
                const nextOrganizationId = Number(event.target.value);
                setSwitchingOrganizationId(nextOrganizationId);
                queryClient.removeQueries({ queryKey: ["drive-items"] });
                queryClient.removeQueries({ queryKey: ["group"] });
                queryClient.removeQueries({ queryKey: ["tags"] });
                rememberOrganization(nextOrganizationId);
                void navigate(`/organizations/${nextOrganizationId}/drive`);
              }}
            >
              {outsideOrganization && (
                <option value={outsideOrganization.id}>
                  {/* 長い組織名は末尾が切れるので、未所属であることを先に示す。 */}
                  {`未所属：${outsideOrganization.name ?? `組織 ${outsideOrganization.id}`}`}
                </option>
              )}
              {activeMemberships.map((membership) => (
                <option
                  key={membership.organization.id}
                  value={membership.organization.id}
                >
                  {membership.organization.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="org-name">Organization</span>
          )}
          <span className="user-chip">
            {auth.user?.display_name ?? auth.user?.name ?? "未設定ユーザー"}
          </span>
          <span className="role-chip">
            {canUseSystemAdmin(auth.user) ? "system_admin" : selectedMembership?.role}
          </span>
          <IconButton
            label={colorModeLabel}
            className="color-mode-toggle"
            aria-pressed={colorMode === "dark"}
            onClick={() => setColorMode(nextColorMode)}
          >
            {colorMode === "light" ? (
              <Moon size={18} aria-hidden="true" />
            ) : (
              <Sun size={18} aria-hidden="true" />
            )}
          </IconButton>
          <IconButton
            label="ログアウト"
            onClick={() => logoutMutation.mutate()}
            disabled={logoutMutation.isPending}
          >
            <LogOut size={18} aria-hidden="true" />
          </IconButton>
        </div>
      </header>
      <div className="app-body">
        <Sidebar />
        <main className="app-main">
          <OfflineNotice />
          {isSwitchingOrganization ? (
            <div className="content-loading" role="status">
              組織を切り替えています
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>
      {drawerOpen ? (
        <div
          className="drawer-layer"
          onKeyDown={(event) => event.key === "Escape" && setDrawerOpen(false)}
        >
          <button
            type="button"
            className="drawer-backdrop"
            aria-label="メニューを閉じる"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="mobile-drawer" aria-label="モバイルメニュー">
            <Sidebar onNavigate={() => setDrawerOpen(false)} />
            <div className="mobile-drawer-actions">
              <IconButton
                label={colorModeLabel}
                aria-pressed={colorMode === "dark"}
                onClick={() => setColorMode(nextColorMode)}
              >
                {colorMode === "light" ? (
                  <Moon size={18} aria-hidden="true" />
                ) : (
                  <Sun size={18} aria-hidden="true" />
                )}
              </IconButton>
              <IconButton
                label="ログアウト"
                onClick={() => logoutMutation.mutate()}
                disabled={logoutMutation.isPending}
              >
                <LogOut size={18} aria-hidden="true" />
              </IconButton>
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  );
}

/** 使っている途中で通信が切れたとき。再読み込みで入力中の内容を失わずに、保存済みの内容を読めるようにする。 */
function OfflineNotice() {
  const offline = !useOnline();
  const [open, setOpen] = useState(false);
  const saved = useReadableTranscripts(offline);
  if (!offline || !saved?.length) return null;
  return (
    <>
      <div className="offline-notice" role="status">
        <span>インターネットに接続されていません。</span>
        <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
          保存済みの文字起こしを読む
        </Button>
      </div>
      <Modal open={open} title="オフライン" onClose={() => setOpen(false)}>
        {open && <OfflineTranscripts />}
      </Modal>
    </>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const auth = useAuth();
  const location = useLocation();
  const organizationId = selectedOrganizationIdFor(location.pathname, auth.user);
  const audioPreferences = useAudioPreferences(organizationId);
  // 一括処理型を許可した組織にだけ入口を出す。確認できるまでは出さない。権限を失った後の再取得の失敗でも隠す。
  // システム管理者は、所属していない組織や AI 機能が無効な組織でも履歴を閲覧するので、閲覧できるなら出す。
  const canBatch =
    audioPreferences.isSuccess &&
    (canStartOrganizing(audioPreferences.data, "batch") ||
      (canUseSystemAdmin(auth.user) && audioPreferences.data.enabled));
  const canOpenOrganizationManagement =
    organizationId !== null && canManageOrganization(auth.user, organizationId);
  const drivePath = organizationId
    ? `/organizations/${organizationId}/drive`
    : "/drive";
  const trashPath = organizationId
    ? `/organizations/${organizationId}/trash`
    : "/trash";
  const groupPath = organizationId
    ? `/organizations/${organizationId}/settings/group`
    : "/settings/group";
  return (
    <nav className="sidebar" aria-label="メインナビゲーション">
      <div className="sidebar-section">
        {canBatch && (
          <NavLink
            className="nav-create"
            to={`/organizations/${organizationId}/ai-batch`}
            onClick={onNavigate}
          >
            <Sparkles size={18} aria-hidden="true" />
            素材整理AI
          </NavLink>
        )}
        <NavLink to={drivePath} onClick={onNavigate}>
          <HardDrive size={18} aria-hidden="true" />
          ドライブ
        </NavLink>
        {organizationId !== null && (
          <NavLink to={`/organizations/${organizationId}/tags`} onClick={onNavigate}>
            <Tags size={18} aria-hidden="true" />
            タグ
          </NavLink>
        )}
        <NavLink to={trashPath} onClick={onNavigate}>
          <Trash2 size={18} aria-hidden="true" />
          ゴミ箱
        </NavLink>
        <NavLink to={groupPath} onClick={onNavigate}>
          <Users size={18} aria-hidden="true" />
          グループ
        </NavLink>
        <NavLink to="/settings/user" onClick={onNavigate}>
          <UserRound size={18} aria-hidden="true" />
          ユーザー情報
        </NavLink>
        <NavLink to="/organizations/join" onClick={onNavigate}>
          <PlusCircle size={18} aria-hidden="true" />
          新しい組織に参加
        </NavLink>
      </div>
      {canOpenOrganizationManagement && organizationId !== null ? (
        <div className="sidebar-section">
          <NavLink to={organizationManagementPath(organizationId)} onClick={onNavigate}>
            <Users size={18} aria-hidden="true" />
            組織管理
          </NavLink>
        </div>
      ) : null}
      {canUseSystemAdmin(auth.user) ? (
        <div className="sidebar-section">
          <NavLink to="/system-admin/dashboard" onClick={onNavigate}>
            <Shield size={18} aria-hidden="true" />
            システム管理
          </NavLink>
          <NavLink to="/system-admin/organizations" onClick={onNavigate}>
            <Building2 size={18} aria-hidden="true" />
            ほかの組織を開く
          </NavLink>
        </div>
      ) : null}
      {organizationId !== null ? (
        <SidebarStorageUsage organizationId={organizationId} />
      ) : null}
    </nav>
  );
}
