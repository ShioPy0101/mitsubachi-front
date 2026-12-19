import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { authKeys, fetchCurrentUser, verifyEmailToken } from "./api";
import {
  EMAIL_CHANGE_LOGIN_PATH,
  type EmailChangeReauthentication,
} from "./emailChangeFlow";
import { AUTH_RETURN_PATH_KEY } from "./LoginPage";

export function VerifyPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const sentRef = useRef(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (rawToken: string) => {
      // 未ログイン時の初回 /me がmagic link検証後に401を返すと、作成済みsessionを
      // unauthenticated状態で上書きするため、検証前に古い認証確認を確実に止める。
      await queryClient.cancelQueries({ queryKey: authKeys.me });
      const verification = await verifyEmailToken(rawToken);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== authKeys.me[0],
      });

      // 新しいsessionでの /me 成功を確認してから保護画面へ進み、通信順序によって
      // 「セッション期限切れ」が表示される競合を防ぐ。
      const user = await queryClient.fetchQuery({
        queryKey: authKeys.me,
        queryFn: ({ signal }) => fetchCurrentUser({ signal }),
        staleTime: 0,
      });
      return { user, verification };
    },
    onSuccess: ({ user, verification }) => {
      const returnPath = localStorage.getItem(AUTH_RETURN_PATH_KEY);
      if (returnPath) {
        localStorage.removeItem(AUTH_RETURN_PATH_KEY);
      }
      if (verification.email_change_reauthenticated === true) {
        const state: EmailChangeReauthentication = {
          emailChangeReauthenticatedAt: Date.now(),
          emailChangeUserId: user.id,
        };
        void navigate("/settings/user", { replace: true, state });
        return;
      }
      void navigate(returnPath ?? "/", { replace: true });
    },
  });

  useEffect(() => {
    if (!token || sentRef.current) return;
    sentRef.current = true;
    mutation.mutate(token);
  }, [mutation, token]);

  if (!token) {
    return (
      <main className="state-page">
        <h1>検証リンクが無効です</h1>
        <p>メール内のリンクをもう一度確認してください。</p>
        <Link
          to={
            params.get("intent") === "email_change"
              ? EMAIL_CHANGE_LOGIN_PATH
              : "/sign-in"
          }
        >
          ログインリンクを再発行する
        </Link>
      </main>
    );
  }

  return (
    <main className="state-page" aria-busy={mutation.isPending}>
      <h1>メールリンクを確認しています</h1>
      {mutation.isError ? (
        <>
          <p>リンクを確認できませんでした。期限切れの可能性があります。</p>
          <Link
            to={
              params.get("intent") === "email_change"
                ? EMAIL_CHANGE_LOGIN_PATH
                : "/sign-in"
            }
          >
            ログインリンクを再発行する
          </Link>
        </>
      ) : (
        <p>確認が終わるまでこの画面でお待ちください。</p>
      )}
    </main>
  );
}
