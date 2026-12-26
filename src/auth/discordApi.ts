import { z } from "zod";

import { apiRequest } from "../api/client";
import { verificationSchema } from "./api";

const path = "/api/v1/auth/discord";
const linkPath = "/api/v1/me/discord_account";
const authorizationUrlSchema = z.object({ authorization_url: z.string() });

export const discordKeys = {
  availability: ["auth", "discord", "availability"] as const,
};

/** サーバーに Discord の認証情報が設定されているか。 */
export async function fetchDiscordAvailability(signal: AbortSignal) {
  return z.object({ enabled: z.boolean() }).parse(await apiRequest(path, { signal }))
    .enabled;
}

/** 認可画面の URL を受け取る。照合する値は、サーバーが Cookie セッションに置く。 */
export async function startDiscordAuthentication(inviteCode?: string) {
  const { authorization_url } = authorizationUrlSchema.parse(
    await apiRequest(path, {
      method: "POST",
      body: inviteCode ? { invite_code: inviteCode } : {},
    }),
  );
  return authorization_url;
}

/** ログイン中のアカウントへの連携を始め、認可画面の URL を受け取る。 */
export async function startDiscordLinking() {
  return authorizationUrlSchema.parse(await apiRequest(linkPath, { method: "POST" }))
    .authorization_url;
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
