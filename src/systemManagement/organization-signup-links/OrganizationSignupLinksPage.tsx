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
  fetchSignupLinks,
  formatRemainingUses,
  registrationMethods,
  signupLinkKeys,
  signupLinkStatuses,
} from "./api";

export function OrganizationSignupLinksPage() {
  const [params] = useSearchParams();
  const queryString = adminQueryString(params);
  const query = useQuery({
    queryKey: signupLinkKeys.list(queryString),
    queryFn: () => fetchSignupLinks(queryString),
  });
  return (
    <AdminFrame
      title="セルフサービス招待リンク"
      actions={
        <>
          <Link className="button button-ghost" to="/system-admin/organizations">
            組織一覧へ戻る
          </Link>
          <Link
            className="button button-primary"
            to="/system-admin/organization-signup-links/new"
          >
            リンクを発行
          </Link>
        </>
      }
    >
      <p>
        同じURLを複数の新規利用者が使い、それぞれ自分の組織を作成します。登録済みの利用者は使えません。
      </p>
      <AdminSearch
        fields={[
          {
            name: "status",
            label: "状態",
            options: Object.entries(signupLinkStatuses).map(([value, label]) => ({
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
            aria-label="セルフサービス招待リンクの一覧"
            tabIndex={0}
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col" className="admin-table-primary">
                    管理用の名称
                  </th>
                  <th scope="col">状態</th>
                  <th scope="col">残り利用可能回数</th>
                  <th scope="col">累計利用回数</th>
                  <th scope="col">登録方法</th>
                  <th scope="col">AI利用ポリシー</th>
                  <th scope="col">有効期限</th>
                  <th scope="col">発行日時</th>
                </tr>
              </thead>
              <tbody>
                {data.map((link) => (
                  <tr key={link.id}>
                    <td>
                      <Link
                        className="admin-table-link"
                        to={`/system-admin/organization-signup-links/${link.id}`}
                      >
                        {link.admin_name}
                      </Link>
                    </td>
                    <td>{signupLinkStatuses[link.status]}</td>
                    <td>{formatRemainingUses(link.remaining_uses)}</td>
                    <td>{link.used_count.toLocaleString("ja-JP")}回</td>
                    <td>{registrationMethods[link.registration_method]}</td>
                    <td>{link.ai_usage_policy.name}</td>
                    <td>
                      {link.expires_at ? formatDateTime(link.expires_at) : "期限なし"}
                    </td>
                    <td>{formatDateTime(link.created_at)}</td>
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
