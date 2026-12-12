import type { UseQueryResult } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useLocation, useSearchParams } from "react-router-dom";

import { ApiError } from "../../api/errors";
import type { AdminMeta } from "../../api/schemas";
import { Button } from "../../components/Button";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { Pagination } from "../../components/Pagination";
import { monitoringLinks } from "./adminNavigation";

export function AdminLayout() {
  const { pathname } = useLocation();
  const monitoringActive = monitoringLinks.some(
    ({ to }) => pathname === to || pathname.startsWith(to + "/"),
  );
  const section = pathname.split("/")[2];
  const sectionLabel = {
    organizations: "組織",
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
            共有ドライブへ戻る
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
          <NavLink to="/system-admin/ai-gateway-settings">AI基盤設定</NavLink>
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

export function AdminFrame({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="admin-section">
      <div className="admin-section-header">
        <h2>{title}</h2>
        {actions ? <div className="toolbar">{actions}</div> : null}
      </div>
      {children}
    </section>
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

export function QueryState<T>({
  query,
  emptyTitle = "条件に一致する項目はありません。",
  children,
}: {
  query: UseQueryResult<T>;
  emptyTitle?: string;
  children: (data: T) => React.ReactNode;
}) {
  if (query.isLoading) return <LoadingIndicator label="読み込んでいます" />;
  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyState title="対象が見つかりません。" />;
    }
    return (
      <ErrorState
        message={errorMessage(query.error)}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  if (!query.data) return <EmptyState title={emptyTitle} />;
  return children(query.data);
}

export function PaginatedState<T extends { data: unknown[]; meta: AdminMeta }>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => React.ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  return (
    <QueryState query={query}>
      {(data) =>
        data.data.length === 0 ? (
          <EmptyState title="条件に一致する項目はありません。" />
        ) : (
          <>
            {children(data)}
            <Pagination
              meta={data.meta}
              onPageChange={(page) => {
                const next = new URLSearchParams(params);
                next.set("page", String(page));
                setParams(next);
              }}
              onPerPageChange={(perPage) => {
                const next = new URLSearchParams(params);
                next.set("page", "1");
                next.set("per_page", String(perPage));
                setParams(next);
              }}
            />
          </>
        )
      }
    </QueryState>
  );
}

export function DetailList({
  items,
}: {
  items: Array<{ label: string; value: React.ReactNode }>;
}) {
  return (
    <dl className="detail-list">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function adminQueryString(params: URLSearchParams) {
  const next = new URLSearchParams(params);
  if (!next.get("page")) next.set("page", "1");
  return `?${next.toString()}`;
}

export function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    return `HTTPステータス: ${error.status}。${error.message}`;
  }
  return error instanceof Error ? error.message : "処理に失敗しました。";
}
