import { NavLink } from "react-router-dom";
import { aiProcessingLinks } from "../components/adminNavigation";

// AI処理の4画面の切り替え。監査ログは、ほかの3画面で足りないときに見る補助の画面なので最後に置く。
export function AiProcessingTabs() {
  return (
    <nav className="ai-trace-tabs" aria-label="AI処理の画面">
      {aiProcessingLinks.map(({ to, label }) => (
        <NavLink key={to} to={to}>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}
