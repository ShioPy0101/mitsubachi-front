import { Link } from "react-router-dom";

import { formatAuditTargetType } from "../../components/auditFormat";
import { adminUiPath } from "../api";

const sensitiveKeyPattern =
  /password|password_confirmation|token|access_token|refresh_token|csrf_token|authenticity_token|authorization|cookie|session|secret|api_key|invite_code|magic_link|private_key/i;

export {
  formatAuditAction,
  formatAuditOutcome,
  formatAuditTargetType,
  formatCompactDateTime,
  formatDateTime,
} from "../../components/auditFormat";

export function summarizeChangeSet(
  changeSet?: Record<string, [unknown, unknown]> | null,
) {
  if (!changeSet || Object.keys(changeSet).length === 0) return "—";
  const keys = Object.keys(changeSet).filter((key) => {
    const [before, after] = changeSet[key] ?? [];
    return JSON.stringify(before) !== JSON.stringify(after);
  });
  if (keys.length === 0) return "—";
  if (keys.length === 1) {
    const key = keys[0];
    const [before, after] = changeSet[key] ?? [];
    return `${key}: ${formatValue(before)} → ${formatValue(after)}`;
  }
  return `${keys.length}項目を変更`;
}

export function AuditChangeSetView({
  changeSet,
}: {
  changeSet?: Record<string, [unknown, unknown]> | null;
}) {
  if (!changeSet || Object.keys(changeSet).length === 0)
    return <p>変更内容はありません。</p>;
  const rows = Object.entries(changeSet).filter(
    ([, [before, after]]) => JSON.stringify(before) !== JSON.stringify(after),
  );
  if (rows.length === 0) return <p>変更内容はありません。</p>;
  return (
    <table className="admin-table">
      <thead>
        <tr>
          <th scope="col">項目</th>
          <th scope="col">変更前</th>
          <th scope="col">変更後</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([key, [before, after]]) => (
          <tr key={key}>
            <td>{key}</td>
            <td>{formatValue(before, key)}</td>
            <td>{formatValue(after, key)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AuditMetadataView({
  metadata,
}: {
  metadata?: Record<string, unknown> | null;
}) {
  if (!metadata || Object.keys(metadata).length === 0)
    return <p>追加情報はありません。</p>;
  return (
    <dl className="detail-list">
      {Object.entries(metadata).map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{formatValue(value, key)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AuditTargetLink({
  targetType,
  targetId,
}: {
  targetType?: string | null;
  targetId?: number | null;
}) {
  if (!targetType || !targetId) return <>{formatAuditTargetType(targetType)}</>;
  const href = targetHref(targetType, targetId);
  const label = `${formatAuditTargetType(targetType)} ${targetId}`;
  return href ? <Link to={href}>{label}</Link> : <>{label}</>;
}

export function targetHref(targetType: string, targetId: number) {
  if (targetType === "User") return adminUiPath(`/users/${targetId}`);
  if (targetType === "Organization") {
    return `/system-admin/organizations/${targetId}`;
  }
  if (targetType === "DriveItem") {
    return adminUiPath(`/drive-items/${targetId}`);
  }
  return null;
}

export function formatValue(value: unknown, key = ""): string {
  if (sensitiveKeyPattern.test(key)) return "********";
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string")
    return sensitiveKeyPattern.test(value) ? "********" : value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(maskSensitive(value));
}

export function maskSensitive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => maskSensitive(item));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      sensitiveKeyPattern.test(key) ? "********" : maskSensitive(item),
    ]),
  );
}
