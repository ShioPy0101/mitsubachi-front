import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";

import { AudioOrganizationSettings } from "../../aiMaterials/AudioOrganizationSettings";
import { organizationManagementPath } from "../../organizationManagement/paths";
import { storageDetails } from "../../storage/storageUnits";
import { OrganizationOfflinePolicy } from "./OrganizationOfflinePolicy";
import { OrganizationUploadPolicy } from "./OrganizationUploadPolicy";
import { adminKeys, fetchOrganization } from "../api";
import { AdminFrame, DetailList, QueryState } from "../components/AdminScaffold";
import { formatDateTime } from "../../components/auditFormat";

export function AdminOrganizationDetailPage() {
  const id = Number(useParams().organizationId);
  const query = useQuery({
    queryKey: adminKeys.organization(id),
    queryFn: () => fetchOrganization(id),
    enabled: Number.isSafeInteger(id) && id > 0,
  });

  return (
    <QueryState query={query}>
      {(organization) => {
        const organizationFilter = `?organization_id=${organization.id}`;
        return (
          <AdminFrame
            title={organization.name}
            actions={
              <>
                <Link
                  className="button button-secondary"
                  to={`/organizations/${organization.id}/drive`}
                >
                  ドライブを開く
                </Link>
                <Link
                  className="button button-secondary"
                  to={organizationManagementPath(organization.id)}
                >
                  組織管理を開く
                </Link>
                <Link className="button button-ghost" to="/system-admin/organizations">
                  組織一覧へ戻る
                </Link>
              </>
            }
          >
            <div className="form-grid">
              <section
                className="form-group"
                aria-labelledby="organization-settings-title"
              >
                <h3 id="organization-settings-title">基本設定</h3>
                <DetailList
                  items={[
                    { label: "組織ID", value: organization.id },
                    { label: "説明", value: organization.description },
                    {
                      label: "作成日時",
                      value: formatDateTime(organization.created_at),
                    },
                    ...storageDetails({
                      ...organization,
                      storage_used_bytes: organization.storage_bytes,
                    }),
                  ]}
                />
                <Link
                  className="button button-secondary settings-link"
                  to={`/system-admin/organizations/${id}/edit`}
                >
                  基本設定を編集
                </Link>
              </section>
              <section
                className="form-group"
                aria-labelledby="organization-members-title"
              >
                <h3 id="organization-members-title">メンバー</h3>
                <DetailList
                  items={[{ label: "有効な所属数", value: organization.users_count }]}
                />
                <div className="action-row">
                  <Link
                    className="button button-secondary"
                    to={`/system-admin/organizations/${id}/members`}
                  >
                    所属ユーザーを表示
                  </Link>
                  <Link
                    className="button button-primary"
                    to={`/system-admin/organizations/${id}/invites/new`}
                  >
                    招待コードを発行
                  </Link>
                </div>
              </section>
              <section
                className="form-group"
                aria-labelledby="organization-files-title"
              >
                <h3 id="organization-files-title">ファイルと操作履歴</h3>
                <div className="action-row">
                  <Link
                    className="button button-ghost"
                    to={`/system-admin/drive-items${organizationFilter}`}
                  >
                    ファイル一覧
                  </Link>
                  <Link
                    className="button button-ghost"
                    to={`/system-admin/operation-logs${organizationFilter}`}
                  >
                    操作履歴
                  </Link>
                  <Link
                    className="button button-ghost"
                    to={`/system-admin/file-access-logs${organizationFilter}`}
                  >
                    ファイルアクセス履歴
                  </Link>
                </div>
              </section>
            </div>
            <OrganizationUploadPolicy organizationId={organization.id} />
            <OrganizationOfflinePolicy organizationId={organization.id} />
            <AudioOrganizationSettings organizationId={organization.id} />
          </AdminFrame>
        );
      }}
    </QueryState>
  );
}
