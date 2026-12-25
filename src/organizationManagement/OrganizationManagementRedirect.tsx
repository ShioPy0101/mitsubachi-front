import { Navigate } from "react-router-dom";

import { canManageOrganization, canUseSystemAdmin } from "../auth/permissions";
import { useAuth } from "../auth/useAuth";
import { selectedOrganizationIdFor } from "../drive/organizationSelection";
import { organizationManagementPath } from "./paths";

// 廃止した組織一覧の URL。ブックマークから開いた人を、共有ドライブで選択中の組織の管理画面へ送る。
export function OrganizationManagementRedirect() {
  const { user } = useAuth();
  const selected = selectedOrganizationIdFor("/", user);
  let to = "/403";
  if (selected !== null && canManageOrganization(user, selected)) {
    to = organizationManagementPath(selected);
  } else if (canUseSystemAdmin(user)) {
    // どの組織にも所属しないシステム管理者は選択中の組織を持たないので、システム管理の一覧から選ぶ。
    to = "/system-admin/organizations";
  } else if (canManageOrganization(user)) {
    // 選択中の組織は管理できないが、別の組織の管理者ではある。組織は共有ドライブで切り替える。
    to = "/";
  }
  return <Navigate to={to} replace />;
}
