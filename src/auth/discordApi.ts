import { z } from "zod";

import { apiRequest } from "../api/client";
import { verificationSchema } from "./api";

const path = "/api/v1/auth/discord";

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
  const { authorization_url } = z.object({ authorization_url: z.string() }).parse(
    await apiRequest(path, {
      method: "POST",
      body: inviteCode ? { invite_code: inviteCode } : {},
    }),
  );
  return authorization_url;
}

export async function completeDiscordAuthentication(input: {
  code: string;
  state: string;
}) {
  return verificationSchema.parse(
    await apiRequest(`${path}/callback`, { method: "POST", body: input }),
  );
}
