import { z } from "zod";

import { apiRequest } from "../api/client";
import { meSchema, type CurrentUser } from "../api/schemas";

export const authKeys = {
  me: ["auth", "me"] as const,
};

export async function fetchCurrentUser(
  options: { signal?: AbortSignal } = {},
): Promise<CurrentUser> {
  const response = await apiRequest<unknown>("/api/v1/me", {
    signal: options.signal,
  });
  return meSchema.parse(response).user;
}

export function login(email: string) {
  return apiRequest<{ message?: string }>("/api/v1/auth/login", {
    method: "POST",
    body: { email },
  });
}

export function registerByInvite(
  email: string,
  inviteCode: string,
  displayName?: string,
) {
  return apiRequest<{ message?: string }>("/api/v1/auth/create", {
    method: "POST",
    body: { email, invite_code: inviteCode, display_name: displayName },
  });
}

export function checkRegistrationInvitation(inviteCode: string, signal: AbortSignal) {
  return apiRequest<undefined>("/api/v1/auth/invitations/check", {
    method: "POST",
    body: { invite_code: inviteCode },
    signal,
  });
}

export const verificationSchema = z.object({
  // 組織作成の招待で登録したときだけ届く。
  created_organization: z.object({ id: z.number() }).nullish(),
  // ログイン中のアカウントに Discord を連携したときだけ true。
  linked: z.boolean().optional(),
});

export type Verification = z.infer<typeof verificationSchema>;

export async function verifyEmailToken(token: string) {
  return verificationSchema.parse(
    await apiRequest<unknown>("/api/v1/auth/verify", {
      method: "POST",
      body: { token },
    }),
  );
}

/** ログインのメールに載っている確認コードで、メールを申し込んだこのブラウザにログインする。 */
export async function verifyLoginCode(code: string) {
  return verificationSchema.parse(
    await apiRequest<unknown>("/api/v1/auth/login/code", {
      method: "POST",
      body: { code },
    }),
  );
}

export async function updateCurrentUser(input: {
  displayName: string;
}): Promise<CurrentUser> {
  const response = await apiRequest<unknown>("/api/v1/me", {
    method: "PATCH",
    body: { display_name: input.displayName },
  });
  return meSchema.parse(response).user;
}

export function requestEmailChange(email: string) {
  return apiRequest<{ message?: string; pending_email?: string }>(
    "/api/v1/me/email_change",
    {
      method: "POST",
      body: { email },
    },
  );
}

export function verifyEmailChange(token: string) {
  return apiRequest<{ message?: string; email?: string }>(
    "/api/v1/me/email_change/verify",
    {
      method: "POST",
      body: { token },
    },
  );
}

export function cancelEmailChange() {
  return apiRequest<{ message?: string }>("/api/v1/me/email_change", {
    method: "DELETE",
  });
}

export function logout() {
  return apiRequest<unknown>("/api/v1/logout", {
    method: "DELETE",
  });
}
