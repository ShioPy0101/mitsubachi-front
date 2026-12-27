import type { CurrentUser } from "../api/schemas";
import { canUseSystemAdmin } from "../auth/permissions";

const storageKey = "mitsubachi.currentOrganizationId";

// 組織が URL に無い画面（ユーザー情報など）と、次に開いたときに使う。
export function rememberOrganization(organizationId: number) {
  window.localStorage.setItem(storageKey, String(organizationId));
}

export function selectedOrganizationIdFor(pathname: string, user: CurrentUser | null) {
  const match = /^\/organizations\/(\d+)(?:\/|$)/.exec(pathname);
  if (match) return Number(match[1]);

  const storedOrganizationId = Number(window.localStorage.getItem(storageKey));
  // システム管理者は所属していない組織も選べる（サーバーの認可と同じ条件）。権限を失うと、保存した選択も使わなくなる。
  if (
    Number.isSafeInteger(storedOrganizationId) &&
    storedOrganizationId > 0 &&
    (canUseSystemAdmin(user) ||
      user?.memberships.some(
        (membership) =>
          membership.status === "active" &&
          membership.organization.id === storedOrganizationId,
      ))
  ) {
    return storedOrganizationId;
  }

  return (
    user?.memberships.find((membership) => membership.status === "active")?.organization
      .id ?? null
  );
}
