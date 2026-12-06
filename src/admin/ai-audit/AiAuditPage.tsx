import { useQuery } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import { adminOrganizationIdFromParam } from "../api";
import {
  AdminFrame,
  AdminSearch,
  PaginatedState,
  adminQueryString,
} from "../components/AdminScaffold";
import { formatCompactDateTime } from "../components/logFormat";

const event = z.object({
  id: z.number(),
  created_at: z.string(),
  organization_id: z.number().nullable(),
  actor_user_id: z.number().nullable(),
  audio_job_id: z.number().nullable(),
  analysis_id: z.number().nullable(),
  event: z.string(),
  operation: z.string(),
  details: z.record(z.string(), z.unknown()),
});
const response = z.object({
  data: z.array(event),
  meta: z.object({
    current_page: z.number(),
    per_page: z.number(),
    total_count: z.number(),
    total_pages: z.number(),
  }),
});
const events: Record<string, string> = {
  queued: "受付",
  claimed: "実行開始",
  saved: "端末の結果を保存",
  completed: "完了",
  failed: "失敗",
  usage_rejected: "使用量上限で拒否",
  settings_updated: "設定変更",
  created: "フラグ作成",
  updated: "フラグ変更",
  organization_updated: "組織のフラグ変更",
};
const operations: Record<string, string> = {
  split: "音声分割",
  transcription: "クラウド文字起こし",
  browser_transcription: "ブラウザ文字起こし",
  summary: "Gemini要約",
  feature_flag: "Feature Flag",
  tenant_settings: "組織設定",
  membership_settings: "ユーザー設定",
};

export function AiAuditPage() {
  const org = adminOrganizationIdFromParam(useParams().organizationId);
  const [params] = useSearchParams();
  const filters = adminQueryString(params);
  const path = org
    ? `/api/v1/organizations/${org}/admin/ai_audit_events`
    : "/api/v1/system_admin/ai_audit_events";
  const query = useQuery({
    queryKey: ["ai-audit", org, filters],
    queryFn: async () => response.parse(await apiRequest(path + filters)),
  });

  return (
    <AdminFrame title="AI監査ログ">
      <AdminSearch
        fields={[
          {
            name: "event",
            label: "結果",
            options: Object.entries(events).map(([value, label]) => ({ value, label })),
          },
          { name: "audio_job_id", label: "音声ジョブID" },
        ]}
      />
      <PaginatedState query={query}>
        {({ data }) => (
          <div
            className="operation-log-table-wrapper"
            role="region"
            aria-label="AI監査ログ一覧"
            tabIndex={0}
          >
            <table className="admin-table">
              <caption>AI監査ログ一覧</caption>
              <thead>
                <tr>
                  <th>発生日時</th>
                  <th>組織ID</th>
                  <th>ユーザーID</th>
                  <th>操作</th>
                  <th>結果</th>
                  <th>ジョブID</th>
                  <th>解析ID</th>
                  <th>詳細</th>
                </tr>
              </thead>
              <tbody>
                {data.map((row) => (
                  <tr key={row.id}>
                    <td>{formatCompactDateTime(row.created_at)}</td>
                    <td>{row.organization_id ?? "—"}</td>
                    <td>{row.actor_user_id ?? "—"}</td>
                    <td>{operations[row.operation] ?? row.operation}</td>
                    <td>{events[row.event] ?? row.event}</td>
                    <td>{row.audio_job_id ?? "—"}</td>
                    <td>{row.analysis_id ?? "—"}</td>
                    <td>
                      {Object.keys(row.details).length ? (
                        <details>
                          <summary>詳細</summary>
                          <pre>{JSON.stringify(row.details, null, 2)}</pre>
                        </details>
                      ) : (
                        "—"
                      )}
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
