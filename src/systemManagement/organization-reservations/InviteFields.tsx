import type { InviteInput } from "./api";

// 予約の作成と招待の再発行で共通の入力。空欄はサーバーの既定に任せる。
export function InviteFields() {
  return (
    <>
      <label className="field">
        <span>招待先のメールアドレス（任意）</span>
        <input type="email" name="email" autoComplete="off" />
        <small className="field-hint">
          指定すると、このメールアドレスだけが招待コードを使えます。
        </small>
      </label>
      <label className="field">
        <span>招待コードの有効期限（任意）</span>
        <input type="datetime-local" name="expires_at" />
      </label>
    </>
  );
}

export function inviteInput(form: HTMLFormElement): InviteInput {
  const data = new FormData(form);
  const email = data.get("email");
  const expiresAt = data.get("expires_at");
  return {
    ...(typeof email === "string" && email.trim() ? { email: email.trim() } : {}),
    ...(typeof expiresAt === "string" && expiresAt
      ? { expires_at: new Date(expiresAt).toISOString() }
      : {}),
  };
}
