import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, NavLink, Outlet, useParams } from "react-router-dom";

import { canManageOrganization, canUseSystemAdmin } from "../auth/permissions";
import { useAuth } from "../auth/useAuth";
import { QueryState } from "../components/ManagementScaffold";
import { fetchManagedOrganization, organizationManagementKeys } from "./api";

import { organizationManagementPath } from "./paths";

export function OrganizationManagementLayout() {
  const { user } = useAuth();
  const { organizationId: target } = useParams();
  const organizationId = Number(target);
  const validTarget = Number.isSafeInteger(organizationId) && organizationId > 0;
  const allowedHere = canManageOrganization(
    user,
    validTarget ? organizationId : undefined,
  );
  const organization = useQuery({
    queryKey: organizationManagementKeys.organization(user?.id ?? 0, organizationId),
    queryFn: ({ signal }) => fetchManagedOrganization(organizationId, signal),
    enabled: !!user && validTarget && allowedHere,
  });

  if ((target !== undefined && !validTarget) || !allowedHere) {
    return <Navigate to="/403" replace />;
  }

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div className="admin-header-inner">
          <h1>組織管理</h1>
          <div className="action-row">
            <Link to="/" className="button button-secondary">
              共有ドライブへ戻る
            </Link>
            {canUseSystemAdmin(user) ? (
              <Link to="/system-admin">システム管理</Link>
            ) : null}
          </div>
        </div>
      </header>
      <div className="admin-page">
        <main className="admin-main">
          {validTarget ? (
            <QueryState query={organization}>
              {(data) => (
                <>
                  <nav className="admin-breadcrumbs" aria-label="パンくず">
                    {canUseSystemAdmin(user) ? (
                      <Link to="/system-admin/organizations">組織一覧</Link>
                    ) : (
                      <Link to="/">共有ドライブ</Link>
                    )}
                    <span aria-hidden="true">/</span>
                    <span>{data.name}</span>
                  </nav>
                  <nav className="admin-tabs" aria-label="組織管理メニュー">
                    <NavLink to={organizationManagementPath(data.id)} end>
                      組織情報
                    </NavLink>
                    <NavLink to={`${organizationManagementPath(data.id)}/members`}>
                      メンバー一覧
                    </NavLink>
                    <NavLink
                      to={`${organizationManagementPath(data.id)}/operation-logs`}
                    >
                      操作履歴
                    </NavLink>
                    <NavLink
                      to={`${organizationManagementPath(data.id)}/file-access-logs`}
                    >
                      ファイルアクセス履歴
                    </NavLink>
                  </nav>
                  <Outlet key={data.id} context={{ organization: data }} />
                </>
              )}
            </QueryState>
          ) : (
            <Outlet />
          )}
        </main>
      </div>
    </div>
  );
}
