const LP_ORIGIN =
  import.meta.env.VITE_LP_ORIGIN || "https://info.mitsubachi.shiosalt.com";

export function directInviteUrl(code: string) {
  const url = new URL("/sign-up", window.location.origin);
  url.searchParams.set("invite", code);
  return url.toString();
}

/** フラグメントはサーバーへ送信されないため、LPのアクセスログに招待コードが残らない。 */
export function lpInviteUrl(code: string, origin = LP_ORIGIN) {
  const url = new URL("/", origin);
  url.hash = new URLSearchParams({ invite: code }).toString();
  return url.toString();
}
