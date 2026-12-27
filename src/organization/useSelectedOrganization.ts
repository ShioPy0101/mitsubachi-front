import { useQuery } from "@tanstack/react-query";

import type { CurrentUser } from "../api/schemas";
import { canUseSystemAdmin } from "../auth/permissions";
import {
  fetchManagedOrganization,
  organizationManagementKeys,
} from "../organizationManagement/api";

// 選択中の組織の名前と所属。所属の一覧に無い組織を開いたシステム管理者には、名前をサーバーから取得する。
// 組織管理の画面と同じキャッシュを使い、組織名の変更をすぐに反映する。
export function useSelectedOrganization(
  organizationId: number | null,
  user: CurrentUser | null,
) {
  const membership = user?.memberships.find(
    ({ status, organization }) =>
      status === "active" && organization.id === organizationId,
  );
  const outside = organizationId !== null && !membership && canUseSystemAdmin(user);
  const query = useQuery({
    queryKey: organizationManagementKeys.organization(
      user?.id ?? 0,
      organizationId ?? 0,
    ),
    queryFn: ({ signal }) => fetchManagedOrganization(organizationId ?? 0, signal),
    enabled: outside,
    retry: false,
  });
  return {
    membership,
    // システム管理者として開いている、所属していない組織。名前は取得できるまで無い。
    outside: outside ? { id: organizationId, name: query.data?.name } : undefined,
  };
}
