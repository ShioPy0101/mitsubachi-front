import { useEffect, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";

import { ApiError } from "../api/errors";
import { BrandMark } from "../components/BrandMark";
import { FieldError } from "../components/FieldError";
import { isUnusableInvitation } from "./authForm";
import { AuthMethodForms } from "./AuthMethodForms";
import { useDiscordAvailability } from "./useDiscord";

export const AUTH_RETURN_PATH_KEY = "mitsubachi.auth.returnPath";
const USER_SETTINGS_PATH = "/settings/user";
// 選んでいる方法のフォーム。共通の招待コード欄で Enter を押したときも、このフォームを送る。
const METHOD_FORM_ID = "auth-method-form";

/** ログインと、招待コードを手で入力する新規登録。招待リンクからの登録は InviteSignUpPage で受け付ける。 */
export function LoginPage({ mode }: { mode: "login" | "register" }) {
  const location = useLocation();
  const navigationState: unknown = location.state;
  const returnPath = returnPathFrom(navigationState);
  const [inviteCode, setInviteCode] = useState("");
  const [inviteError, setInviteError] = useState<string>();
  const discordAvailable = useDiscordAvailability();
  const formProps = {
    id: METHOD_FORM_ID,
    mode,
    resolveInviteCode: () => {
      if (mode === "login") return undefined;
      const code = inviteCode.trim();
      setInviteError(code ? undefined : "招待コードを入力してください。");
      return code || null;
    },
    // 招待コードの問題は、共通の入力欄に理由を示す。
    onInvitationError: (error: unknown) => {
      if (mode === "login" || !isInvitationError(error)) return false;
      setInviteError(error.message);
      return true;
    },
  };

  useEffect(() => {
    if (!returnPath) return;
    localStorage.setItem(AUTH_RETURN_PATH_KEY, returnPath);
  }, [returnPath]);

  // 配布済みの招待リンクは /sign-up?invite= のままなので、転送を無くさないこと。
  // 専用の画面へ移し、この画面では招待コードを受け取らない。
  if (mode === "register") {
    const invite = new URLSearchParams(location.search).get("invite");
    if (invite)
      return (
        <Navigate to={`/sign-up/invite?${new URLSearchParams({ invite })}`} replace />
      );
  }

  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="auth-title">
        <BrandMark />
        <h1 id="auth-title">{mode === "login" ? "ログイン" : "招待コードで登録"}</h1>
        {returnPath ? (
          <p>
            {returnPath === USER_SETTINGS_PATH
              ? "ログイン後にユーザー情報の画面へ戻ります。"
              : "ログイン後に招待確認画面へ戻ります。"}
          </p>
        ) : null}
        <div className="form-stack">
          {mode === "register" ? (
            <label className="field">
              <span>招待コード</span>
              <input
                form={METHOD_FORM_ID}
                type="text"
                autoComplete="off"
                value={inviteCode}
                onChange={(event) => {
                  setInviteCode(event.target.value);
                  setInviteError(undefined);
                }}
                aria-invalid={Boolean(inviteError)}
              />
              <FieldError error={inviteError} />
            </label>
          ) : null}
          {/* 手で入力するコードは種類が分からないので、どちらも選べるようにし、使えなければサーバーが断る。 */}
          <AuthMethodForms
            {...formProps}
            methods={discordAvailable ? ["email", "discord"] : ["email"]}
            onMethodChange={() => setInviteError(undefined)}
            sentNotice="に確認メールを送信しました。届かない場合や入力を間違えた場合は、メールアドレスを直して再送信できます。招待コードは、登録が完了するまで使用済みになりません。有効なのは、最後に送信したメールのリンクだけです。"
          />
        </div>
        <Link
          to={mode === "login" ? "/sign-up" : "/sign-in"}
          state={navigationState}
          className="text-button"
        >
          {mode === "login" ? "招待コードで登録する" : "ログインへ戻る"}
        </Link>
        <Link to="/drive" className="muted-link">
          ログイン済みの場合はドライブへ
        </Link>
        <Link to="/privacy" className="muted-link">
          プライバシーポリシー
        </Link>
      </section>
    </main>
  );
}

/** 招待コードの入力欄に示す問題か。宛先と違うメールアドレスのように、ほかの入力が原因のものも含む。 */
function isInvitationError(error: unknown): error is ApiError {
  return (
    isUnusableInvitation(error) ||
    (error instanceof ApiError && Boolean(error.code?.startsWith("invitation_")))
  );
}

// 戻り先は決まった画面だけを受け付ける。
function returnPathFrom(state: unknown) {
  const from = (state as { from?: { pathname?: unknown } } | null)?.from;
  return typeof from?.pathname === "string" &&
    (from.pathname === USER_SETTINGS_PATH ||
      from.pathname.startsWith("/organization-invitations/"))
    ? from.pathname
    : null;
}
