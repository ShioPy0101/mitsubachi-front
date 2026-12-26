import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { ApiError } from "../api/errors";
import { authKeys, fetchCurrentUser, verifyEmailToken } from "./api";
import { AUTH_RETURN_PATH_KEY } from "./LoginPage";

// メールのリンクは正しいが、招待の側の理由で登録できない場合。やり直しても解決しないので、サーバーの説明を示す。
const registrationClosedCodes = new Set([
  "invitation_exhausted",
  "invitation_expired",
  "invitation_revoked",
  "new_users_only",
  "registration_conflict",
]);

export function VerifyPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const registering = params.get("purpose") === "registration";
  const sentRef = useRef(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (rawToken: string) => {
      // 未ログイン時の初回 /me がmagic link検証後に401を返すと、作成済みsessionを
      // unauthenticated状態で上書きするため、検証前に古い認証確認を確実に止める。
      await queryClient.cancelQueries({ queryKey: authKeys.me });
      const { created_organization: created } = await verifyEmailToken(rawToken);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== authKeys.me[0],
      });

      // 新しいsessionでの /me 成功を確認してから保護画面へ進み、通信順序によって
      // 「セッション期限切れ」が表示される競合を防ぐ。
      await queryClient.fetchQuery({
        queryKey: authKeys.me,
        queryFn: ({ signal }) => fetchCurrentUser({ signal }),
        staleTime: 0,
      });
      return created;
    },
    onSuccess: (created) => {
      const returnPath = localStorage.getItem(AUTH_RETURN_PATH_KEY);
      if (returnPath) {
        localStorage.removeItem(AUTH_RETURN_PATH_KEY);
      }
      // 作成した組織を開くと、その組織が選択中になる。ほかに所属する組織があっても優先する。
      void navigate(
        created ? `/organizations/${created.id}/drive` : (returnPath ?? "/"),
        { replace: true },
      );
    },
  });

  useEffect(() => {
    if (!token || sentRef.current) return;
    sentRef.current = true;
    mutation.mutate(token);
  }, [mutation, token]);

  const closedMessage =
    mutation.error instanceof ApiError &&
    registrationClosedCodes.has(mutation.error.code ?? "")
      ? mutation.error.message
      : null;

  if (!token) {
    return (
      <main className="state-page">
        <h1>検証リンクが無効です</h1>
        <p>メール内のリンクをもう一度確認してください。</p>
        <Link to="/sign-in">ログインリンクを再発行する</Link>
      </main>
    );
  }

  return (
    <main className="state-page" aria-busy={mutation.isPending}>
      <h1>メールリンクを確認しています</h1>
      {closedMessage ? (
        <>
          <p role="alert">{closedMessage}</p>
          <Link to="/sign-in">登録済みの方はログイン</Link>
        </>
      ) : mutation.isError && registering ? (
        <>
          <p>
            リンクを確認できませんでした。期限切れか、新しいメールを送信した可能性があります。
            最後に届いたメールのリンクを開くか、招待コードでもう一度お申し込みください。
          </p>
          <Link to="/sign-up">招待コードで登録をやり直す</Link>
        </>
      ) : mutation.isError ? (
        <>
          <p>リンクを確認できませんでした。期限切れの可能性があります。</p>
          <Link to="/sign-in">ログインリンクを再発行する</Link>
        </>
      ) : (
        <p>確認が終わるまでこの画面でお待ちください。</p>
      )}
    </main>
  );
}
