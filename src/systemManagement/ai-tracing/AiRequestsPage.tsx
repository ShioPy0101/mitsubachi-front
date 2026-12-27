import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { AdminFrame, AdminSearch, PaginatedState } from "../components/AdminScaffold";
import { AiProcessingTabs } from "./AiProcessingTabs";
import { AiRequestsTable } from "./AiRequestsTable";
import { fetchAiRequests } from "./api";
import { verdicts } from "./labels";
import { idTypes, tracingQuery } from "./query";

const options = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

export function AiRequestsPage() {
  const [params] = useSearchParams();
  const query = tracingQuery(params, [
    "organization_id",
    "source_name",
    "operation",
    "stage",
    "model",
    "verdict",
  ]);
  const requests = useQuery({
    queryKey: ["system-admin", "ai-requests", query],
    queryFn: ({ signal }) => fetchAiRequests(query, signal),
  });
  return (
    <AdminFrame title="AIリクエスト履歴">
      <AiProcessingTabs />
      <AdminSearch
        key={params.toString()}
        busy={requests.isFetching}
        fields={[
          { name: "id_type", label: "IDの種類", options: idTypes },
          { name: "id", label: "ID" },
          { name: "source_name", label: "素材名" },
          { name: "organization_id", label: "組織ID", type: "number" },
          {
            name: "operation",
            label: "処理種別",
            options: options({
              transcription: "文字起こし",
              collection_review: "文章補正・命名・意思決定",
              summary: "素材ごとの補正・要約",
            }),
          },
          {
            name: "stage",
            label: "補正の段階",
            options: options({
              text: "文章補正・命名",
              station_names: "固有名詞・タグの意思決定",
            }),
          },
          { name: "model", label: "モデル" },
          { name: "verdict", label: "結果", options: options(verdicts) },
          { name: "from", label: "期間（開始日）", type: "date" },
          { name: "to", label: "期間（終了日）", type: "date" },
        ]}
      />
      <p className="board-muted ai-trace-note">
        1行が、提供元への呼び出し1回です。送る前にGatewayが断ったもの（利用枠など）は、処理履歴の経過に出ます。
      </p>
      <PaginatedState query={requests}>
        {({ data }) => <AiRequestsTable rows={data} />}
      </PaginatedState>
    </AdminFrame>
  );
}
