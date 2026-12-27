import { useState } from "react";

import type { AuthFormProps } from "./authForm";
import { AuthMethodPicker, type AuthMethod } from "./AuthMethodPicker";
import { DiscordAuthForm } from "./DiscordAuthForm";
import { EmailAuthForm } from "./EmailAuthForm";

/**
 * 使える認証方式のフォームを出す。2つあれば切り替えられるようにし、初めはメールアドレスを選んでおく。
 * 方式ごとにフォームを分け、片方の入力や検証が、もう片方の送信に影響しないようにする。
 */
export function AuthMethodForms({
  methods,
  sentNotice,
  discordDescription,
  onMethodChange,
  ...formProps
}: AuthFormProps & {
  /** 1つ以上。 */
  methods: AuthMethod[];
  sentNotice?: string;
  discordDescription?: string;
  onMethodChange?: () => void;
}) {
  // 本人が選んだ方式だけを持つ。初期値と分けておけば、再描画や methods の変化で選び直されない。
  const [picked, setPicked] = useState<AuthMethod | null>(null);
  const method =
    picked && methods.includes(picked)
      ? picked
      : methods.includes("email")
        ? "email"
        : methods[0];

  return (
    <>
      {methods.length > 1 ? (
        <AuthMethodPicker
          legend={formProps.mode === "login" ? "ログイン方法" : "登録方法"}
          methods={methods}
          value={method}
          onChange={(next) => {
            onMethodChange?.();
            setPicked(next);
          }}
        />
      ) : null}
      {method === "email" ? (
        <EmailAuthForm {...formProps} sentNotice={sentNotice} />
      ) : (
        <DiscordAuthForm {...formProps} description={discordDescription} />
      )}
    </>
  );
}
