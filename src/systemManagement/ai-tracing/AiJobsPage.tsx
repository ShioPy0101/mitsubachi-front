import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { AdminFrame, AdminSearch, PaginatedState } from "../components/AdminScaffold";
import { AiJobsTable } from "./AiJobsTable";
import { AiProcessingTabs } from "./AiProcessingTabs";
import { fetchAiJobs } from "./api";
import { idTypes, tracingQuery } from "./query";

export function AiJobsPage() {
  const [params] = useSearchParams();
  const query = tracingQuery(params, [
    "organization_id",
    "source_name",
    "processing_mode",
    "model",
    "outcome",
  ]);
  const jobs = useQuery({
    queryKey: ["system-admin", "ai-jobs", query],
    queryFn: ({ signal }) => fetchAiJobs(query, signal),
  });
  return (
    <AdminFrame title="AI処理履歴">
      <AiProcessingTabs />
      <AdminSearch
        key={params.toString()}
        busy={jobs.isFetching}
        fields={[
          { name: "id_type", label: "IDの種類", options: idTypes },
          { name: "id", label: "ID" },
          { name: "source_name", label: "素材名" },
          { name: "organization_id", label: "組織ID", type: "number" },
          {
            name: "outcome",
            label: "結果",
            options: [
              { value: "active", label: "処理中・待機中" },
              { value: "completed", label: "完了" },
              { value: "failed", label: "失敗" },
              { value: "interrupted", label: "中断" },
            ],
          },
          {
            name: "processing_mode",
            label: "処理の入口",
            options: [
              { value: "drive", label: "ドライブ" },
              { value: "batch", label: "一括処理" },
            ],
          },
          { name: "model", label: "モデル" },
          { name: "from", label: "期間（開始日）", type: "date" },
          { name: "to", label: "期間（終了日）", type: "date" },
        ]}
      />
      <PaginatedState query={jobs}>
        {({ data }) => <AiJobsTable rows={data} />}
      </PaginatedState>
    </AdminFrame>
  );
}
