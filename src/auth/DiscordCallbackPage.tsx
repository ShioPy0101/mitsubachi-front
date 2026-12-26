import { useContext, useEffect } from "react";
import { Link } from "react-router-dom";

import { AuthContext } from "./AuthContext";
import { useCompleteAuthentication } from "./useCompleteAuthentication";
import { completeDiscordAuthentication } from "./discordApi";
import { useSecretSearchParams } from "./useSecretSearchParams";

/** Discord の認可画面から戻る画面。認可コードは一度しか使えず、短い時間で切れるので、開いたらすぐに送る。 */
export function DiscordCallbackPage() {
  const params = useSecretSearchParams();
  const code = params.get("code");
  const state = params.get("state");
  const mutation = useCompleteAuthentication(completeDiscordAuthentication);
  const { mutate } = mutation;
  // ログイン中なら、設定の画面から連携を始めた人。
  const signedIn = useContext(AuthContext)?.status === "authenticated";

  useEffect(() => {
    if (!code || !state) return;
    // 開発時の StrictMode は effect を2回実行する。破棄される1回目では送らず、残る方の画面で結果を受け取る。
    const timer = setTimeout(() => mutate({ code, state }), 0);
    return () => clearTimeout(timer);
  }, [mutate, code, state]);

  // 認可画面で断ると、code の代わりに error が付いて戻る。
  const message =
    !code || !state ? "Discordでの認証は完了していません。" : mutation.error?.message;

  return (
    <main className="state-page" aria-busy={mutation.isPending}>
      <h1>
        {message
          ? "Discordで続行できませんでした"
          : "Discordのアカウントを確認しています"}
      </h1>
      {message ? (
        <>
          <p role="alert">{message}</p>
          {signedIn ? (
            <Link to="/settings/user">ユーザー情報へ戻る</Link>
          ) : (
            <>
              <p>
                新規登録の方は、招待リンクをもう一度開いてください。登録済みの方は、ログイン画面からやり直せます。
              </p>
              <Link to="/sign-in">ログイン画面へ</Link>
            </>
          )}
        </>
      ) : (
        <p>確認が終わるまでこの画面でお待ちください。</p>
      )}
    </main>
  );
}
