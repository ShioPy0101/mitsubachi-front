import { Link, NavLink, Outlet, useLocation, useSearchParams } from "react-router-dom";

import { Button } from "../../components/Button";
import { aiProcessingLinks, monitoringLinks } from "./adminNavigation";

export function AdminLayout() {
  const { pathname } = useLocation();
  const monitoringActive = monitoringLinks.some(
    ({ to }) => pathname === to || pathname.startsWith(to + "/"),
  );
  const aiProcessingActive = aiProcessingLinks.some(
    ({ to }) => pathname === to || pathname.startsWith(to + "/"),
  );
  const section = pathname.split("/")[2];
  const sectionLabel = {
    organizations: "組織",
    "organization-reservations": "組織作成予約",
    "organization-signup-links": "セルフサービス招待リンク",
    users: "ユーザー",
    "drive-items": "ファイル",
  }[section];
  const activeLog = monitoringLinks.find(
    ({ to }) => pathname === to || pathname.startsWith(to + "/"),
  );

  return (
    <div className="admin-shell system-admin-shell">
      <header className="admin-header">
        <div className="admin-header-inner">
          <h1>システム管理</h1>
          <Link className="button button-secondary" to="/">
            ドライブへ戻る
          </Link>
        </div>
      </header>
      <div className="admin-page">
        <nav className="admin-tabs" aria-label="管理メニュー">
          <NavLink to="/system-admin/dashboard">概要</NavLink>
          <NavLink to="/system-admin/organizations">組織</NavLink>
          <NavLink to="/system-admin/users">ユーザー</NavLink>
          <NavLink to="/system-admin/drive-items">ファイル</NavLink>
          <NavLink
            to="/system-admin/monitoring"
            className={monitoringActive ? "active" : undefined}
          >
            ログ・利用状況
          </NavLink>
          <NavLink
            to="/system-admin/ai-status"
            className={aiProcessingActive ? "active" : undefined}
          >
            AI処理
          </NavLink>
          <NavLink to="/system-admin/ai-usage-policies">AI利用ポリシー</NavLink>
          <NavLink to="/system-admin/ai-provider-quota">AI利用枠</NavLink>
        </nav>
        {sectionLabel || activeLog ? (
          <nav className="admin-breadcrumbs" aria-label="パンくず">
            {activeLog ? (
              <>
                <Link to="/system-admin/monitoring">ログ・利用状況</Link>
                <span aria-hidden="true">/</span>
                <Link to={activeLog.to}>{activeLog.label}</Link>
              </>
            ) : (
              <Link to={"/system-admin/" + section}>{sectionLabel}</Link>
            )}
          </nav>
        ) : null}
        <main className="admin-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export function AdminSearch({
  fields = ["q"],
  busy = false,
}: {
  fields?:
    | Array<{
        name: string;
        label: string;
        type?: string;
        placeholder?: string;
        options?: Array<{ value: string; label: string }>;
      }>
    | string[];
  busy?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const normalized = fields.map((field) =>
    typeof field === "string" ? { name: field, label: "検索" } : field,
  );

  return (
    <form
      className="admin-search admin-filter-grid"
      aria-label="検索条件"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const next = new URLSearchParams(params);
        normalized.forEach((field) => {
          const value = form.get(field.name);
          if (typeof value === "string" && value.trim()) next.set(field.name, value);
          else next.delete(field.name);
        });
        next.set("page", "1");
        setParams(next);
      }}
    >
      <div className="admin-search-heading">
        <h3>検索条件</h3>
      </div>
      {normalized.map((field) => (
        <label className="field" key={field.name}>
          <span>{field.label}</span>
          {field.options ? (
            <select name={field.name} defaultValue={params.get(field.name) ?? ""}>
              <option value="">すべて</option>
              {field.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              name={field.name}
              type={field.type ?? "text"}
              placeholder={field.placeholder}
              defaultValue={params.get(field.name) ?? ""}
            />
          )}
        </label>
      ))}
      <div className="admin-search-actions">
        <Button type="submit" variant="secondary" disabled={busy}>
          {busy ? "検索中" : "適用"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => setParams(new URLSearchParams({ page: "1" }))}
        >
          条件をリセット
        </Button>
      </div>
    </form>
  );
}

export function adminQueryString(params: URLSearchParams) {
  const next = new URLSearchParams(params);
  if (!next.get("page")) next.set("page", "1");
  return `?${next.toString()}`;
}

export {
  AdminFrame,
  DetailList,
  PaginatedState,
  QueryState,
} from "../../components/ManagementScaffold";

export { errorMessage } from "../../api/errors";
