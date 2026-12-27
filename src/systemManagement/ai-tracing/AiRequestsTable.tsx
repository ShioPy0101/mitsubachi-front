import { Link } from "react-router-dom";
import type { AiRequestRow } from "./api";
import { AdoptionBadge, HttpStatus, VerdictBadge } from "./badges";
import { dateTime, duration } from "./format";
import { requestKind } from "./labels";

// 一覧では、調べるリクエストを選べるだけの項目に絞る。ID・トークン数・ほかのステータスは詳細で見る。
export function AiRequestsTable({ rows }: { rows: AiRequestRow[] }) {
  return (
    <div
      className="admin-table-scroll"
      role="region"
      aria-label="AIリクエスト一覧"
      tabIndex={0}
    >
      <table className="admin-table ai-trace-table">
        <thead>
          <tr>
            <th scope="col">日時</th>
            <th scope="col">リクエスト</th>
            <th scope="col">対象</th>
            <th scope="col">提供元</th>
            <th scope="col">Gatewayの判定</th>
            <th scope="col">みつばちでの結果</th>
            <th scope="col">所要時間</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <td data-label="日時" className="admin-table-compact">
                {dateTime(row.sent_at ?? row.recorded_at)}
              </td>
              <td data-label="リクエスト">
                <Link to={`/system-admin/ai-requests/${row.key}`}>
                  {requestKind(row.operation, row.stage)} {row.key}
                </Link>
                <div className="board-muted">{row.model ?? "モデル未記録"}</div>
              </td>
              <td data-label="対象" className="ai-trace-wrap">
                {row.jobs.length > 0 ? row.jobs[0].source_name : "—"}
                <div className="board-muted">
                  {row.job_count > 1 ? `ほか${row.job_count - 1}件・` : ""}
                  {row.organization?.name ?? "—"}
                </div>
              </td>
              <td data-label="提供元">
                <HttpStatus value={row.statuses.provider_http} />
                {row.statuses.provider_state && (
                  <div className="board-muted">{row.statuses.provider_state}</div>
                )}
              </td>
              <td data-label="Gatewayの判定">
                <VerdictBadge value={row.statuses.gateway_verdict} />
              </td>
              <td data-label="みつばちでの結果">
                <AdoptionBadge value={row.statuses.adoption} />
              </td>
              <td data-label="所要時間" className="admin-table-number">
                {duration(row.elapsed_ms)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
