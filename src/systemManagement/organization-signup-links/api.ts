import { z } from "zod";

import { apiRequest } from "../../api/client";
import { adminMetaSchema } from "../../api/schemas";
import { adminKeys } from "../api";

const path = "/api/v1/system_admin/organization_signup_links";

const signupLinkSchema = z.object({
  id: z.number(),
  code: z.string(),
  admin_name: z.string(),
  ai_usage_policy: z.object({ id: z.number(), name: z.string() }),
  audio_only_uploads: z.boolean(),
  // 新規登録に使える認証方式。この設定より前の API は返さず、どちらでも登録できる。
  registration_method: z.enum(["any", "email", "discord"]).default("any"),
  // exhausted（残り0回）は回数を足すと再開する。revoked（無効化）は元に戻せない。
  status: z.enum(["active", "exhausted", "expired", "revoked"]),
  // null は無制限。
  remaining_uses: z.number().nullable(),
  used_count: z.number(),
  expires_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
  created_by: z.object({ id: z.number(), display_name: z.string() }),
  created_at: z.string(),
  lock_version: z.number(),
});
export type SignupLink = z.infer<typeof signupLinkSchema>;

const registrantSchema = z.object({
  id: z.number(),
  email: z.string().nullable(),
  discord_username: z.string().nullable().optional(),
  display_name: z.string(),
});

const createdOrganizationSchema = z.object({
  id: z.number(),
  name: z.string(),
  created_at: z.string(),
  registrant: registrantSchema,
  // コピーされた順の紹介の経路。直接の登録では null。識別子と時刻はブラウザが作った、未検証の値。
  referral_route: z
    .array(
      z.object({
        id: z.string(),
        source: z.string(),
        ts: z.number(),
        // そのコピーのリンクから登録した人（一部）。コピーした人ではない。
        registrants: z.array(registrantSchema),
        registrant_count: z.number(),
        // そこからさらにコピーされたリンクも含む登録数。
        descendant_count: z.number(),
      }),
    )
    .nullable()
    // この項目より前の API は返さない。
    .default(null),
});
export type ReferralRoute = NonNullable<
  z.infer<typeof createdOrganizationSchema>["referral_route"]
>;

export const signupLinkStatuses: Record<SignupLink["status"], string> = {
  active: "利用可能",
  exhausted: "残り0回（停止中）",
  expired: "期限切れ",
  revoked: "無効",
};

export const registrationMethods: Record<SignupLink["registration_method"], string> = {
  any: "メールアドレス・Discord",
  email: "メールアドレスのみ",
  discord: "Discordのみ",
};

// サーバーの OrganizationSignupLink::MAXIMUM_USES と同じ。
export const maximumUses = 2 ** 31 - 1;

export const formatRemainingUses = (value: number | null) =>
  value === null ? "無制限" : `${value.toLocaleString("ja-JP")}回`;

export const signupLinkKeys = {
  all: [...adminKeys.all, "organization-signup-links"] as const,
  list: (query: string) => [...signupLinkKeys.all, "list", query] as const,
  detail: (id: number) => [...signupLinkKeys.all, "detail", id] as const,
  organizations: (id: number, query: string) =>
    [...signupLinkKeys.all, "organizations", id, query] as const,
};

const one = (reply: unknown) => z.object({ data: signupLinkSchema }).parse(reply).data;

export async function fetchSignupLinks(query: string) {
  return z
    .object({ data: z.array(signupLinkSchema), meta: adminMetaSchema })
    .parse(await apiRequest(`${path}${query}`));
}

export async function fetchSignupLink(id: number) {
  return one(await apiRequest(`${path}/${id}`));
}

export async function fetchSignupLinkOrganizations(id: number, query: string) {
  return z
    .object({ data: z.array(createdOrganizationSchema), meta: adminMetaSchema })
    .parse(await apiRequest(`${path}/${id}/organizations${query}`));
}

export async function createSignupLink(input: {
  admin_name: string;
  ai_usage_policy_id: number;
  audio_only_uploads: boolean;
  registration_method: SignupLink["registration_method"];
  remaining_uses: number | null;
  expires_at?: string;
}) {
  return one(await apiRequest(path, { method: "POST", body: input }));
}

/** lock_version は画面に表示した時点の版。その後に登録や変更があれば、サーバーが 409 で断る。 */
export async function changeRemainingUses(
  id: number,
  input: { remaining_uses: number | null; lock_version: number },
) {
  return one(await apiRequest(`${path}/${id}`, { method: "PATCH", body: input }));
}

export async function revokeSignupLink(id: number) {
  return one(await apiRequest(`${path}/${id}/revoke`, { method: "POST" }));
}
