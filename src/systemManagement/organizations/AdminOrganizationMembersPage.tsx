import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { invalidateAudioPreferences } from "../../aiMaterials/audioPreferences";
import { AiMembershipSettings } from "../../aiMaterials/AiMembershipSettings";
import { authKeys } from "../../auth/api";
import { Button } from "../../components/Button";
import { useToast } from "../../components/ToastProvider";
import { groupKeys } from "../../groupApi";
import { organizationManagementKeys } from "../../organizationManagement/api";
import {
  adminKeys,
  fetchOrganization,
  fetchSystemMemberships,
  type ManagedMembership,
  updateSystemMembership,
} from "../api";
import {
  AdminFrame,
  PaginatedState,
  QueryState,
  adminQueryString,
} from "../components/AdminScaffold";
import { errorMessage } from "../../api/errors";

const roleLabels = { member: "メンバー", organization_admin: "組織管理者" };
const statusLabels = {
  active: "有効",
  suspended: "停止中",
  invited: "招待中",
  left: "退会済み",
  removed: "除外済み",
};

export function AdminOrganizationMembersPage() {
  const organizationId = Number(useParams().organizationId);
  const [params, setParams] = useSearchParams();
  const filters = new URLSearchParams(params);
  filters.delete("member");
  const queryString = adminQueryString(filters);
  const selectedUserId = Number(params.get("member"));
  const organization = useQuery({
    queryKey: adminKeys.organization(organizationId),
    queryFn: () => fetchOrganization(organizationId),
  });
  const memberships = useQuery({
    queryKey: adminKeys.memberships(organizationId, queryString),
    queryFn: ({ signal }) =>
      fetchSystemMemberships(organizationId, queryString, signal),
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
          <PaginatedState query={memberships}>
            {({ data }) => (
              <>
                <div
                  className="admin-table-scroll"
                  role="region"
                  aria-label="所属メンバー"
                  tabIndex={0}
                >
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th scope="col" className="admin-table-primary">
                          アカウント
                        </th>
                        <th scope="col" className="admin-table-compact">
                          組織内の権限
                        </th>
                        <th scope="col" className="admin-table-compact">
                          所属状態
                        </th>
                        <th scope="col" className="admin-table-compact">
                          所属の操作
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.map((member) => (
                        <tr key={member.id}>
                          <td className="admin-table-primary">
                            <Link to={`/system-admin/users/${member.user_id}`}>
                              {member.display_name}
                            </Link>
                            <br />
                            {member.email}
                          </td>
                          <td>{roleLabels[member.role]}</td>
                          <td>{statusLabels[member.status]}</td>
                          <td>
                            {member.status === "active" ||
                            member.status === "suspended" ? (
                              <Button
                                variant="secondary"
                                aria-pressed={member.user_id === selectedUserId}
                                onClick={() => {
                                  const next = new URLSearchParams(params);
                                  next.set("member", String(member.user_id));
                                  setParams(next);
                                }}
                              >
                                所属設定
                              </Button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {data
                  .filter(
                    ({ user_id, status }) =>
                      user_id === selectedUserId &&
                      (status === "active" || status === "suspended"),
                  )
                  .map((member) => (
                    <MembershipSettings
                      key={`${member.id}-${member.role}-${member.status}`}
                      organizationId={org.id}
                      member={member}
                    />
                  ))}
              </>
            )}
          </PaginatedState>
        </AdminFrame>
      )}
    </QueryState>
  );
}

function MembershipSettings({
  organizationId,
  member,
}: {
  organizationId: number;
  member: ManagedMembership;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: (attributes: Parameters<typeof updateSystemMembership>[2]) =>
      updateSystemMembership(organizationId, member.id, attributes),
    onSuccess: async () => {
      await Promise.all([
        invalidateAudioPreferences(queryClient, organizationId, member.user_id),
        queryClient.invalidateQueries({ queryKey: adminKeys.all }),
        queryClient.invalidateQueries({ queryKey: organizationManagementKeys.all }),
        queryClient.invalidateQueries({ queryKey: groupKeys.detail(organizationId) }),
        queryClient.invalidateQueries({ queryKey: authKeys.me }),
      ]);
      toast.show({ tone: "success", message: "所属設定を更新しました。" });
    },
    onError: (error) => toast.show({ tone: "danger", message: errorMessage(error) }),
  });

  return (
    <section
      className="system-admin-panel"
      aria-label={`${member.display_name}の所属設定`}
    >
      <h3>{member.display_name}の所属設定</h3>
      <form
        className="form-stack admin-form"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const role =
            form.get("role") === "organization_admin" ? "organization_admin" : "member";
          const status = form.get("status") === "suspended" ? "suspended" : "active";
          if (role === member.role && status === member.status) return;
          mutation.mutate({
            ...(role !== member.role ? { role } : {}),
            ...(status !== member.status ? { status } : {}),
          });
        }}
      >
        <label className="field">
          <span>組織内の権限</span>
          <select name="role" defaultValue={member.role}>
            <option value="member">メンバー</option>
            <option value="organization_admin">組織管理者</option>
          </select>
        </label>
        <label className="field">
          <span>所属状態</span>
          <select name="status" defaultValue={member.status}>
            <option value="active">有効</option>
            <option value="suspended">停止中</option>
          </select>
        </label>
        <Button type="submit" loading={mutation.isPending}>
          所属設定を保存
        </Button>
      </form>
      {member.status === "active" ? (
        <AiMembershipSettings organizationId={organizationId} userId={member.user_id} />
      ) : null}
    </section>
  );
}
