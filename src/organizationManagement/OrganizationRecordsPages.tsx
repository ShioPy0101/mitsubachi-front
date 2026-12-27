import { useQuery } from "@tanstack/react-query";
import type { ZodType } from "zod";
import { useParams } from "react-router-dom";

import { useAuth } from "../auth/useAuth";
import {
  formatAuditAction,
  formatAuditOutcome,
  formatCompactDateTime,
} from "../components/auditFormat";
import { AdminFrame, PaginatedState } from "../components/ManagementScaffold";
import {
  fetchOrganizationCollection,
  organizationCollections,
  organizationManagementKeys,
} from "./api";
import { usePageSearch } from "./usePageSearch";

const actorLabels = { user: "ユーザー", external_share: "外部共有", anonymous: "匿名" };
const fileActions: Record<string, string> = {
  preview: "プレビュー",
  stream: "ストリーミング",
  download: "ダウンロード",
  bulk_download: "一括ダウンロード",
  download_folder: "フォルダダウンロード",
  download_audio_segments: "音声区間のダウンロード",
};

function useRecords<T>(
  collection: Parameters<typeof fetchOrganizationCollection>[1],
  schema: ZodType<T>,
) {
  const { user } = useAuth();
  const organizationId = Number(useParams().organizationId);
  const page = usePageSearch();
  return useQuery({
    queryKey: [
      ...organizationManagementKeys.organization(user?.id ?? 0, organizationId),
      collection,
      page,
    ],
    queryFn: ({ signal }) =>
      fetchOrganizationCollection(organizationId, collection, schema, page, signal),
  });
}

function RecordsTable({
  label,
  headers,
  children,
}: {
  label: string;
  headers: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="admin-table-scroll" role="region" aria-label={label} tabIndex={0}>
      <table className="admin-table">
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function ManagedMembersPage() {
  const query = useRecords("members", organizationCollections.members);
  return (
    <AdminFrame title="メンバー一覧">
      <PaginatedState query={query}>
        {({ data }) => (
          <RecordsTable
            label="メンバー一覧"
            headers={["表示名", "組織内の権限", "所属状態", "参加日時"]}
          >
            {data.map((member) => (
              <tr key={member.id}>
                <td>{member.display_name}</td>
                <td>
                  {member.role === "organization_admin" ? "組織管理者" : "メンバー"}
                </td>
                <td>{member.status === "active" ? "有効" : "停止中"}</td>
                <td>{formatCompactDateTime(member.joined_at)}</td>
              </tr>
            ))}
          </RecordsTable>
        )}
      </PaginatedState>
    </AdminFrame>
  );
}

export function OrganizationOperationLogsPage() {
  const query = useRecords("operation_logs", organizationCollections.operation_logs);
  return (
    <AdminFrame title="操作履歴">
      <PaginatedState query={query}>
        {({ data }) => (
          <RecordsTable
            label="操作履歴"
            headers={["日時", "実行者", "操作", "対象", "結果"]}
          >
            {data.map((log) => (
              <tr key={log.id}>
                <td>{formatCompactDateTime(log.occurred_at)}</td>
                <td>{log.actor_name ?? actorLabels[log.actor_kind]}</td>
                <td>{formatAuditAction(log.operation_type)}</td>
                <td>{log.target_name ?? "—"}</td>
                <td>{formatAuditOutcome(log.result)}</td>
              </tr>
            ))}
          </RecordsTable>
        )}
      </PaginatedState>
    </AdminFrame>
  );
}

export function OrganizationFileAccessLogsPage() {
  const query = useRecords(
    "drive_item_access_logs",
    organizationCollections.drive_item_access_logs,
  );
  return (
    <AdminFrame title="ファイルアクセス履歴">
      <PaginatedState query={query}>
        {({ data }) => (
          <RecordsTable
            label="ファイルアクセス履歴"
            headers={["日時", "実行者", "操作", "ファイル"]}
          >
            {data.map((log) => (
              <tr key={log.id}>
                <td>{formatCompactDateTime(log.occurred_at)}</td>
                <td>{log.actor_name ?? actorLabels[log.actor_kind]}</td>
                <td>{fileActions[log.action] ?? log.action}</td>
                <td>{log.filename ?? "—"}</td>
              </tr>
            ))}
          </RecordsTable>
        )}
      </PaginatedState>
    </AdminFrame>
  );
}
