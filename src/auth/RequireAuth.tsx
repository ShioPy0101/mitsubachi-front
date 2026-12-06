import { Link, Navigate, Outlet, useLocation } from "react-router-dom";

import { API_BASE_URL } from "../api/client";
import { ErrorState } from "../components/ErrorState";
import { LoadingIndicator } from "../components/LoadingIndicator";
import {
  canUseAdmin,
  canUseSystemAdmin,
  hasAllowedRole,
  type Role,
} from "./permissions";
import { useAuth } from "./useAuth";
import { aiMaterialsReturnPath } from "./returnPath";

export function RequireAuth({
  admin = false,
  system = false,
  allowedRoles,
}: {
  admin?: boolean;
  system?: boolean;
  allowedRoles?: Role[];
}) {
  const auth = useAuth();
  const location = useLocation();

  if (auth.status === "checking") {
    return <LoadingIndicator label="認証状態を確認しています" />;
  }

  if (auth.status === "error") {
    return (
      <main className="state-page" aria-live="polite">
        <ErrorState
          title="API接続を確認できません"
          message={auth.error?.message ?? "認証状態の確認に失敗しました。"}
          onRetry={auth.retryAuthCheck}
        />
        {import.meta.env.DEV ? (
          <dl className="debug-details" aria-label="開発用APIエラー詳細">
            <div>
              <dt>Request URL</dt>
              <dd>{auth.error?.url ?? `${API_BASE_URL}/api/v1/me`}</dd>
            </div>
            <div>
              <dt>Error Type</dt>
              <dd>{auth.error?.kind ?? "unknown"}</dd>
            </div>
            {auth.error?.status ? (
              <div>
                <dt>HTTP Status</dt>
                <dd>{auth.error.status}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </main>
    );
  }

  if (auth.status === "unauthenticated") {
    const returnPath = aiMaterialsReturnPath(location.pathname);
    if (returnPath) {
      return (
        <Navigate to="/login" replace state={{ from: { pathname: returnPath } }} />
      );
    }

    return (
      <main className="state-page" aria-live="polite">
        <section className="error-state session-expired-state" role="status">
          <h2>セッションの有効期限が切れました</h2>
          <p>再度ログインしてください。</p>
          <Link to="/login" className="button button-secondary">
            ログイン画面へ
          </Link>
        </section>
      </main>
    );
  }

  if (allowedRoles && !hasAllowedRole(auth.user, allowedRoles)) {
    return <Navigate to="/403" replace />;
  }

  if (system && !canUseSystemAdmin(auth.user)) {
    return <Navigate to="/403" replace />;
  }

  if (admin && !canUseAdmin(auth.user)) {
    return <Navigate to="/403" replace />;
  }

  return <Outlet />;
}
