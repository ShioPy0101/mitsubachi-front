import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { AiMembershipSettings } from "../../aiMaterials/AiMembershipSettings";
import { adminKeys, fetchOrganization, fetchUsers } from "../api";
import {
  AdminFrame,
  PaginatedState,
  QueryState,
  adminQueryString,
} from "../components/AdminScaffold";

export function AdminOrganizationMembersPage() {
  const organizationId = Number(useParams().organizationId);
  const [params, setParams] = useSearchParams();
  const filters = new URLSearchParams({ organization_id: String(organizationId) });
  if (params.has("page")) filters.set("page", params.get("page")!);
  const queryString = adminQueryString(filters);
  const selectedUserId = Number(params.get("member"));
  const organization = useQuery({
    queryKey: adminKeys.organization(organizationId),
    queryFn: () => fetchOrganization(organizationId),
  });
  const users = useQuery({
    queryKey: adminKeys.users(queryString),
    queryFn: () => fetchUsers(queryString),
  });

  return (
    <QueryState query={organization}>
      {(org) => (
        <AdminFrame
          title={`${org.name}の所属メンバー`}
          actions={
            <Link to={`/system-admin/organizations/${org.id}`}>組織詳細へ戻る</Link>
          }
        >
          <PaginatedState query={users}>
            {({ data }) => (
              <>
                <ul>
                  {data.map((user) => (
                    <li key={user.id}>
                      <button
                        className="button button-secondary"
                        type="button"
                        aria-pressed={user.id === selectedUserId}
                        onClick={() => {
                          const next = new URLSearchParams(params);
                          next.set("member", String(user.id));
                          setParams(next);
                        }}
                      >
                        {user.name || user.email}のAI利用権限
                      </button>
                    </li>
                  ))}
                </ul>
                {data.some(({ id }) => id === selectedUserId) ? (
                  <AiMembershipSettings
                    key={selectedUserId}
                    organizationId={org.id}
                    userId={selectedUserId}
                  />
                ) : null}
              </>
            )}
          </PaginatedState>
        </AdminFrame>
      )}
    </QueryState>
  );
}
