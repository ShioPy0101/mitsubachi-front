import { useContext, useEffect } from "react";
import { Link } from "react-router-dom";

import { ApiError } from "../api/errors";
import { useToast } from "../components/ToastProvider";
import { AuthContext } from "./AuthContext";
import { useCompleteAuthentication } from "./useCompleteAuthentication";
import { completeDiscordAuthentication } from "./discordApi";
import { useSecretSearchParams } from "./useSecretSearchParams";

/** Discord の認可画面から戻る画面。認可コードは一度しか使えず、短い時間で切れるので、開いたらすぐに送る。 */
export function DiscordCallbackPage() {
  const params = useSecretSearchParams();
  const code = params.get("code");
  const state = params.get("state");
  const toast = useToast();
  const mutation = useCompleteAuthentication(completeDiscordAuthentication, {
    onLinked: () =>
      toast.show({ tone: "success", message: "Discordアカウントを連携しました。" }),
  });
  const { mutate } = mutation;
  // ログイン中なら、設定の画面から連携を始めた人。
  const status = useContext(AuthContext)?.status;
  const linking = status === "authenticated";

  useEffect(() => {
    if (!code || !state) return;
    // 開発時の StrictMode は effect を2回実行する。破棄される1回目では送らず、残る方の画面で結果を受け取る。
    const timer = setTimeout(() => mutate({ code, state }), 0);
    return () => clearTimeout(timer);
  }, [mutate, code, state]);

  // 認可画面で断ると、code の代わりに error が付いて戻る。
  const incomplete = !code || !state;
  const failed = incomplete || mutation.isError;
  // ログインと連携では案内が違う。どちらか分かるまでは、確認中のまま待つ。
  const message =
    !failed || status === "checking"
      ? null
      : linking
        ? linkingFailureMessage(params.get("error"), mutation.error)
        : incomplete
          ? "Discordでの認証は完了していません。"
          : mutation.error?.message;

  return (
    <main className="state-page" aria-busy={mutation.isPending}>
      <h1>
        {message
          ? linking
            ? "Discordアカウントの連携"
            : "Discordで続行できませんでした"
          : "Discordのアカウントを確認しています"}
      </h1>
      {message ? (
        <>
          <p role="alert">{message}</p>
          {linking ? (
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

const actionableCodes = new Set([
  "discord_account_already_linked",
  "discord_account_taken",
]);

/** 連携できなかった理由。利用者が対処できるもの以外は、内部の事情を示さない。 */
function linkingFailureMessage(oauthError: string | null, error: Error | null) {
  if (oauthError === "access_denied") return "Discord連携をキャンセルしました。";
  if (error instanceof ApiError && actionableCodes.has(error.code ?? "")) {
    return error.message;
  }
  return "Discordアカウントを連携できませんでした。";
}
