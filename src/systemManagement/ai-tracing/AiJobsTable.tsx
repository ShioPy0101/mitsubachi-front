import { Link } from "react-router-dom";
import type { AiJobRow } from "./api";
import { OutcomeBadge } from "./badges";
import { dateTime, duration } from "./format";
import { stageReason } from "./labels";

export function AiJobsTable({ rows }: { rows: AiJobRow[] }) {
  return (
    <div
      className="admin-table-scroll"
      role="region"
      aria-label="AI処理一覧"
      tabIndex={0}
    >
      <table className="admin-table ai-trace-table">
        <thead>
          <tr>
            <th scope="col">開始</th>
            <th scope="col">素材</th>
            <th scope="col">組織・実行ユーザー</th>
            <th scope="col">結果</th>
            <th scope="col">音声の長さ</th>
            <th scope="col">処理時間</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td data-label="開始" className="admin-table-compact">
                {dateTime(row.started_at)}
              </td>
              <td data-label="素材" className="ai-trace-wrap">
                <Link to={`/system-admin/ai-jobs/${row.id}`}>{row.source.name}</Link>
                <div className="board-muted">
                  ジョブ #{row.id}・
                  {row.processing_mode === "batch" ? "一括処理" : "ドライブ"}
                </div>
              </td>
              <td data-label="組織・実行ユーザー" className="ai-trace-wrap">
                {row.organization.name}
                <div className="board-muted">{row.user.name ?? row.user.email}</div>
              </td>
              <td data-label="結果" className="ai-trace-wrap">
                <OutcomeBadge value={row.outcome} />
                {row.error_code && (
                  <div className="board-muted">{stageReason(row.error_code)}</div>
                )}
              </td>
              <td data-label="音声の長さ" className="admin-table-number">
                {duration(row.source_duration_ms)}
              </td>
              <td data-label="処理時間" className="admin-table-number">
                {duration(row.elapsed_ms)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
