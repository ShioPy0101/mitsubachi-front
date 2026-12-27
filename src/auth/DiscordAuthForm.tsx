import { useState } from "react";

import type { AuthFormProps } from "./authForm";
import { startDiscordAuthentication } from "./discordApi";
import { DiscordButton } from "./DiscordButton";
import { useDiscordRedirect } from "./useDiscord";

/**
 * Discord でのログインと新規登録。招待コードは始めるときに一度だけ送り、その後はサーバーが保持する。
 * 認可画面から戻った後に、ブラウザから招待コードを送り直す必要は無い。
 */
export function DiscordAuthForm({
  id,
  mode,
  resolveInviteCode,
  onInvitationError,
  description,
}: AuthFormProps & { description?: string }) {
  const [error, setError] = useState<string | null>(null);
  const start = useDiscordRedirect(startDiscordAuthentication, {
    onError: (cause) => setError(onInvitationError(cause) ? null : cause.message),
  });

  return (
    <form
      id={id}
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        setError(null);
        const inviteCode = resolveInviteCode();
        if (inviteCode !== null) start.mutate(inviteCode);
      }}
    >
      {description ? <p>{description}</p> : null}
      <DiscordButton
        type="submit"
        // 移動が始まるまで画面は残るので、成功した後も二重に押せないようにする。
        loading={start.isPending || start.isSuccess}
      >
        {mode === "login" ? "Discordでログイン" : "Discordで登録"}
      </DiscordButton>
      <small className="field-hint">
        利用するのは、DiscordのユーザーID・ユーザー名・表示名だけです。メールアドレスや参加しているサーバーの情報は取得しません。
      </small>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
