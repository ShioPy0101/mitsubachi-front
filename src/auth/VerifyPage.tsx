import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";

import { ApiError } from "../api/errors";
import { verifyEmailToken } from "./api";
import { useCompleteAuthentication } from "./useCompleteAuthentication";
import { useSecretSearchParams } from "./useSecretSearchParams";

// メールのリンクは正しいが、招待の側の理由で登録できない場合。やり直しても解決しないので、サーバーの説明を示す。
const registrationClosedCodes = new Set([
  "invitation_exhausted",
  "invitation_expired",
  "invitation_method_not_allowed",
  "invitation_revoked",
  "new_users_only",
  "registration_conflict",
]);

export function VerifyPage() {
  const params = useSecretSearchParams();
  const token = params.get("token");
  const registering = params.get("purpose") === "registration";
  const sentRef = useRef(false);
  const mutation = useCompleteAuthentication(verifyEmailToken);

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
