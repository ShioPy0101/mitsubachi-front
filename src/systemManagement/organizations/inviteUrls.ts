const LP_ORIGIN =
  import.meta.env.VITE_LP_ORIGIN || "https://info.mitsubachi.shiosalt.com";

export const lpPages = [
  { path: "/", name: "通常版" },
  { path: "/station/", name: "駅放送版（/station）" },
  { path: "/rail/", name: "車内放送版（/rail）" },
  { path: "/train/", name: "駅放送・車内放送版（/train）" },
];

export function directInviteUrl(code: string) {
  const url = new URL("/sign-up/invite", window.location.origin);
  url.searchParams.set("invite", code);
  return url.toString();
}

/** フラグメントはサーバーへ送信されないため、LPのアクセスログに招待コードが残らない。 */
export function lpInviteUrl(code: string, path: string, origin = LP_ORIGIN) {
  const url = new URL(path, origin);
  url.hash = new URLSearchParams({ invite: code }).toString();
  return url.toString();
}
