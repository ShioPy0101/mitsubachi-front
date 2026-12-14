import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";

import { adminKeys, adminUiPath, fetchAdminDriveItems } from "../api";
import {
  AdminFrame,
  AdminSearch,
  PaginatedState,
  adminQueryString,
} from "../components/AdminScaffold";

export function AdminDriveItemsPage() {
  const [params] = useSearchParams();
  const queryString = adminQueryString(params);
  const query = useQuery({
    queryKey: adminKeys.driveItems(queryString),
    queryFn: () => fetchAdminDriveItems(queryString),
  });
  return (
    <AdminFrame title="ファイル">
      <AdminSearch
        fields={[
          { name: "q", label: "検索" },
          { name: "organization_id", label: "組織ID" },
          { name: "user_id", label: "所有者ID" },
          {
            name: "item_type",
            label: "種別",
            options: [
              { value: "file", label: "file" },
              { value: "directory", label: "directory" },
            ],
          },
          {
            name: "deleted",
            label: "削除状態",
            options: [
              { value: "active", label: "有効" },
              { value: "deleted", label: "削除済み" },
            ],
          },
        ]}
      />
      <PaginatedState query={query}>
        {(data) => (
          <div
            className="admin-table-scroll"
            role="region"
            aria-label="ファイル一覧"
            tabIndex={0}
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col" className="admin-table-number">
                    ID
                  </th>
                  <th scope="col" className="admin-table-primary">
                    Name
                  </th>
                  <th scope="col" className="admin-table-compact">
                    Type
                  </th>
                  <th>Organization</th>
                  <th scope="col" className="admin-table-compact">
                    Deleted
                  </th>
                  <th scope="col" className="admin-table-compact">
                    Detail
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.data.map((item) => (
                  <tr key={item.id}>
                    <td className="admin-table-number">{item.id}</td>
                    <td className="admin-table-primary">{item.name}</td>
                    <td>{item.item_type}</td>
                    <td>{item.organization_name ?? item.organization_id}</td>
                    <td>{item.deleted_at ? "削除済み" : "—"}</td>
                    <td>
                      <Link to={adminUiPath(`/drive-items/${item.id}`)}>詳細</Link>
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
