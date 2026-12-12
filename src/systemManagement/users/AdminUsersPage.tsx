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
          { name: "q", label: "検索" },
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
      <PaginatedState query={query}>
        {(data) => (
          <table className="admin-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>メールアドレス</th>
                <th>名前</th>
                <th>システム権限</th>
                <th>状態</th>
                <th>詳細</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((user) => (
                <tr key={user.id}>
                  <td>{user.id}</td>
                  <td>{user.email}</td>
                  <td>{user.name ?? "—"}</td>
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
        )}
      </PaginatedState>
    </AdminFrame>
  );
}
