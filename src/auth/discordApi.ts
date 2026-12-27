import { z } from "zod";

import { apiRequest } from "../api/client";
import { verificationSchema } from "./api";
import type { ReferralElement } from "./referral";

const path = "/api/v1/auth/discord";
const linkPath = "/api/v1/me/discord_account";
const authorizationUrlSchema = z.object({ authorization_url: z.string() });

export const discordKeys = {
  availability: ["auth", "discord", "availability"] as const,
  link: (token: string) => ["auth", "discord", "link", token] as const,
};

/** サーバーに Discord の認証情報が設定されているか。 */
export async function fetchDiscordAvailability(signal: AbortSignal) {
  return z.object({ enabled: z.boolean() }).parse(await apiRequest(path, { signal }))
    .enabled;
}

/** 認可画面の URL を受け取る。照合する値は、サーバーが Cookie セッションに置く。 */
export async function startDiscordAuthentication({
  inviteCode,
  referralRoute,
}: {
  inviteCode?: string;
  referralRoute?: ReferralElement[];
}) {
  const { authorization_url } = authorizationUrlSchema.parse(
    await apiRequest(path, {
      method: "POST",
      body: inviteCode
        ? { invite_code: inviteCode, referral_route: referralRoute }
        : {},
    }),
  );
  return authorization_url;
}

/** 登録済みのメールアドレスへ、連携に進むリンクを送る。宛先はサーバーが決める。 */
export function requestDiscordLink() {
  return apiRequest<unknown>(`${linkPath}/verification`, { method: "POST" });
}

/** メールのリンクが有効か確かめ、連携先を受け取る。使用済みにはならない。 */
export async function checkDiscordLink(token: string, signal: AbortSignal) {
  return z.object({ email: z.string() }).parse(
    await apiRequest(`${linkPath}/verification/check`, {
      method: "POST",
      body: { token },
      signal,
    }),
  );
}

/** ログイン中のアカウントへの連携を始め、認可画面の URL を受け取る。メールのリンクは使用済みになる。 */
export async function startDiscordLinking(token: string) {
  return authorizationUrlSchema.parse(
    await apiRequest(linkPath, { method: "POST", body: { token } }),
  ).authorization_url;
}

export function unlinkDiscord() {
  return apiRequest<undefined>(linkPath, { method: "DELETE" });
}

/** ログイン・新規登録・連携のどれを確定するかは、始めたときの内容からサーバーが決める。 */
export async function completeDiscordAuthentication(input: {
  code: string;
  state: string;
}) {
  return verificationSchema.parse(
    await apiRequest(`${path}/callback`, { method: "POST", body: input }),
  );
}
