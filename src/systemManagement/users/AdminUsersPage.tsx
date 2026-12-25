import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { adminKeys, adminUiPath, fetchUsers } from "../api";
import {
  AdminFrame,
  AdminSearch,
  PaginatedState,
  adminQueryString,
} from "../components/AdminScaffold";

export function AdminUsersPage() {
  const [params] = useSearchParams();
  const queryString = adminQueryString(params);
  const query = useQuery({
    queryKey: adminKeys.users(queryString),
    queryFn: () => fetchUsers(queryString),
  });
  return (
    <AdminFrame title="ユーザー">
      <AdminSearch
        fields={[
          { name: "q", label: "名前・メール検索" },
          { name: "organization_id", label: "組織ID" },
          {
            name: "role",
            label: "システム権限",
            options: [
              { value: "member", label: "一般ユーザー" },
              { value: "system_admin", label: "システム管理者" },
            ],
          },
          {
            name: "status",
            label: "状態",
            options: [
              { value: "active", label: "有効" },
              { value: "suspended", label: "停止中" },
            ],
          },
        ]}
      />
      <p className="field-hint">メールアドレスは完全一致で検索します。</p>
      <PaginatedState query={query}>
        {(data) => (
          <div
            className="admin-table-scroll"
            role="region"
            aria-label="ユーザー一覧"
            tabIndex={0}
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col" className="admin-table-number">
                    ID
                  </th>
                  <th scope="col" className="admin-table-primary">
                    メールアドレス
                  </th>
                  <th scope="col" className="admin-table-primary">
                    表示名
                  </th>
                  <th scope="col" className="admin-table-compact">
                    システム権限
                  </th>
                  <th scope="col" className="admin-table-compact">
                    状態
                  </th>
                  <th scope="col" className="admin-table-compact">
                    詳細
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.data.map((user) => (
                  <tr key={user.id}>
                    <td className="admin-table-number">{user.id}</td>
                    <td className="admin-table-primary">{user.email ?? "—"}</td>
                    <td className="admin-table-primary">
                      {user.display_name ?? user.name ?? `ユーザー #${user.id}`}
                    </td>
                    <td>
                      {(user.system_admin ?? user.role === "system_admin")
                        ? "システム管理者"
                        : "一般ユーザー"}
                    </td>
                    <td>{user.suspended ? "停止中" : "有効"}</td>
                    <td>
                      <Link to={adminUiPath(`/users/${user.id}`)}>詳細</Link>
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
