import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";

import { authKeys, fetchCurrentUser, type Verification } from "./api";
import { AUTH_RETURN_PATH_KEY } from "./LoginPage";

/** 認証を確定し、新しいsessionで保護画面へ進む。認証方式ごとの画面で共通。 */
export function useCompleteAuthentication<T>(
  authenticate: (input: T) => Promise<Verification>,
  options: { onLinked?: () => void } = {},
) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: T) => {
      // 未ログイン時の初回 /me が認証後に401を返すと、作成済みsessionを
      // unauthenticated状態で上書きするため、認証前に古い認証確認を確実に止める。
      await queryClient.cancelQueries({ queryKey: authKeys.me });
      const verification = await authenticate(input);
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
      return verification;
    },
    onError: () => {
      // 止めた認証確認をやり直す。連携に失敗しても、ログイン中のまま設定の画面へ戻れるようにする。
      void queryClient.invalidateQueries({ queryKey: authKeys.me });
    },
    onSuccess: ({ created_organization: created, linked }) => {
      if (linked) {
        options.onLinked?.();
        void navigate("/settings/user", { replace: true });
        return;
      }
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
}
