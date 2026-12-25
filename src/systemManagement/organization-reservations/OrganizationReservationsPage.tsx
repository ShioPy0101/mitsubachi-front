import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";

import { formatDateTime } from "../../components/auditFormat";
import {
  AdminFrame,
  AdminSearch,
  PaginatedState,
  adminQueryString,
} from "../components/AdminScaffold";
import {
  defaultOrganizationName,
  fetchReservations,
  inviteStatuses,
  reservationKeys,
  reservationStatuses,
} from "./api";

export function OrganizationReservationsPage() {
  const [params] = useSearchParams();
  const queryString = adminQueryString(params);
  const query = useQuery({
    queryKey: reservationKeys.list(queryString),
    queryFn: () => fetchReservations(queryString),
  });
  return (
    <AdminFrame
      title="組織作成予約"
      actions={
        <>
          <Link className="button button-ghost" to="/system-admin/organizations">
            組織一覧へ戻る
          </Link>
          <Link
            className="button button-primary"
            to="/system-admin/organization-reservations/new"
          >
            予約を作成
          </Link>
        </>
      }
    >
      <p>
        招待コードで認証した人が、最初の管理者になって組織を作成します。作成されるまで、組織一覧には表示されません。
      </p>
      <AdminSearch
        fields={[
          {
            name: "status",
            label: "状態",
            options: Object.entries(reservationStatuses).map(([value, label]) => ({
              value,
              label,
            })),
          },
        ]}
      />
      <PaginatedState query={query}>
        {({ data }) => (
          <div
            className="admin-table-scroll"
            role="region"
            aria-label="組織作成予約の一覧"
            tabIndex={0}
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col" className="admin-table-primary">
                    管理用の名称
                  </th>
                  <th scope="col">最初の組織名</th>
                  <th scope="col">AI利用ポリシー</th>
                  <th scope="col">状態</th>
                  <th scope="col">招待コード</th>
                  <th scope="col">予約日時</th>
                </tr>
              </thead>
              <tbody>
                {data.map((reservation) => (
                  <tr key={reservation.id}>
                    <td>
                      <Link
                        className="admin-table-link"
                        to={`/system-admin/organization-reservations/${reservation.id}`}
                      >
                        {reservation.admin_name}
                      </Link>
                    </td>
                    <td>{reservation.organization_name ?? defaultOrganizationName}</td>
                    <td>{reservation.ai_usage_policy.name}</td>
                    <td>{reservationStatuses[reservation.status]}</td>
                    <td>
                      {reservation.invite
                        ? inviteStatuses[reservation.invite.status]
                        : "—"}
                    </td>
                    <td>{formatDateTime(reservation.created_at)}</td>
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
