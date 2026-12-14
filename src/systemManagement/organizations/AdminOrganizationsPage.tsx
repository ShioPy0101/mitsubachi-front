import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";

import { useAuth } from "../../auth/useAuth";
import { canUseSystemAdmin } from "../../auth/permissions";
import { adminKeys, fetchOrganizations } from "../api";
import {
  AdminFrame,
  AdminSearch,
  PaginatedState,
  adminQueryString,
} from "../components/AdminScaffold";

export function AdminOrganizationsPage() {
  const [params] = useSearchParams();
  const auth = useAuth();
  const queryString = adminQueryString(params);
  const query = useQuery({
    queryKey: adminKeys.organizations(queryString),
    queryFn: () => fetchOrganizations(queryString),
  });
  return (
    <AdminFrame
      title="組織"
      actions={
        canUseSystemAdmin(auth.user) ? (
          <Link className="button button-primary" to="/system-admin/organizations/new">
            組織作成
          </Link>
        ) : null
      }
    >
      <AdminSearch
        fields={[
          { name: "q", label: "検索" },
          {
            name: "sort",
            label: "並び替え",
            options: [
              { value: "created_at", label: "作成日時" },
              { value: "name", label: "名前" },
            ],
          },
          {
            name: "direction",
            label: "方向",
            options: [
              { value: "desc", label: "降順" },
              { value: "asc", label: "昇順" },
            ],
          },
        ]}
      />
      <PaginatedState query={query}>
        {(data) => (
          <div
            className="admin-table-scroll"
            role="region"
            aria-label="組織一覧"
            tabIndex={0}
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col" className="admin-table-primary">
                    組織名
                  </th>
                  <th scope="col" className="admin-table-number">
                    組織ID
                  </th>
                  <th scope="col" className="admin-table-number">
                    有効な所属数
                  </th>
                  <th scope="col" className="admin-table-number">
                    使用容量（バイト）
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.data.map((organization) => (
                  <tr key={organization.id}>
                    <td>
                      <Link
                        className="admin-table-link"
                        to={`/system-admin/organizations/${organization.id}`}
                      >
                        {organization.name}
                      </Link>
                    </td>
                    <td className="admin-table-number">{organization.id}</td>
                    <td className="admin-table-number">
                      {organization.users_count ?? "—"}
                    </td>
                    <td className="admin-table-number">
                      {organization.storage_bytes?.toLocaleString("ja-JP") ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PaginatedState>
    </AdminFrame>
  );
}
