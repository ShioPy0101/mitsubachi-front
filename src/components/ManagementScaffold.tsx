import type { UseQueryResult } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { ApiError, errorMessage } from "../api/errors";
import type { AdminMeta } from "../api/schemas";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { LoadingIndicator } from "./LoadingIndicator";
import { Pagination } from "./Pagination";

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
        {actions ? <div className="action-row">{actions}</div> : null}
      </div>
      {children}
    </section>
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
