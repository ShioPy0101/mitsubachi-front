import { Link } from "react-router-dom";

import { AdminFrame } from "./AdminScaffold";
import { monitoringLinks } from "./adminNavigation";

export function AdminMonitoringPage() {
  return (
    <AdminFrame title="ログ・利用状況">
      <div className="toolbar">
        {monitoringLinks.map(({ to, label }) => (
          <Link className="button button-secondary" to={to} key={to}>
            {label}
          </Link>
        ))}
      </div>
    </AdminFrame>
  );
}
