import { useEffect } from "react";
import { Link } from "react-router-dom";

import { useCompleteAuthentication } from "./useCompleteAuthentication";
import { completeXTwitterAuthentication } from "./xTwitterApi";
import { useSecretSearchParams } from "./useSecretSearchParams";

/** X の認可画面から戻る画面。認可コードは一度しか使えず、30秒で切れるので、開いたらすぐに送る。 */
export function XTwitterCallbackPage() {
  const params = useSecretSearchParams();
  const code = params.get("code");
  const state = params.get("state");
  const mutation = useCompleteAuthentication(completeXTwitterAuthentication);
  const { mutate } = mutation;

  useEffect(() => {
    if (!code || !state) return;
    // 開発時の StrictMode は effect を2回実行する。破棄される1回目では送らず、残る方の画面で結果を受け取る。
    const timer = setTimeout(() => mutate({ code, state }), 0);
    return () => clearTimeout(timer);
  }, [mutate, code, state]);

  // 認可画面で断ると、code の代わりに error が付いて戻る。
  const message =
    !code || !state ? "Xでの認証は完了していません。" : mutation.error?.message;

  return (
    <main className="state-page" aria-busy={mutation.isPending}>
      <h1>{message ? "Xで続行できませんでした" : "Xのアカウントを確認しています"}</h1>
      {message ? (
        <>
          <p role="alert">{message}</p>
          <p>
            新規登録の方は、招待リンクをもう一度開いてください。登録済みの方は、ログイン画面からやり直せます。
          </p>
          <Link to="/sign-in">ログイン画面へ</Link>
        </>
      ) : (
        <p>確認が終わるまでこの画面でお待ちください。</p>
      )}
    </main>
  );
}
