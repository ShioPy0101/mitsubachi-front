const KEY = "mitsubachi.auth.loginRequestedAt";
// メールのリンクと確認コードの有効期限に合わせる。
const PERIOD_MS = 15 * 60_000;

/**
 * 確認コードの入力欄を、画面が開き直されても出せるようにする。
 * iOS は、メールのアプリに切り替えている間にホーム画面のアプリを終了させることがある。
 */
export function rememberLoginRequest() {
  localStorage.setItem(KEY, String(Date.now()));
}

export function forgetLoginRequest() {
  localStorage.removeItem(KEY);
}

export function hasRecentLoginRequest() {
  const elapsed = Date.now() - Number(localStorage.getItem(KEY) ?? 0);
  return elapsed >= 0 && elapsed < PERIOD_MS;
}
