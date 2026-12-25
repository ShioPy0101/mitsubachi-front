import { z } from "zod";

import { apiRequest } from "../../api/client";
import { adminMetaSchema } from "../../api/schemas";
import { adminKeys } from "../api";

const path = "/api/v1/system_admin/organization_reservations";

const reservationSchema = z.object({
  id: z.number(),
  // 管理画面だけの呼び名。利用者には organization_name（作成時の組織名）だけが見える。
  admin_name: z.string(),
  // null は指定なし。作成した人の表示名から「〇〇の組織」になる。
  organization_name: z.string().nullable(),
  ai_usage_policy: z.object({ id: z.number(), name: z.string() }),
  audio_only_uploads: z.boolean(),
  status: z.enum(["pending", "completed", "cancelled"]),
  organization: z.object({ id: z.number(), name: z.string() }).nullable(),
  invite: z
    .object({
      code: z.string(),
      email: z.string().nullable(),
      expires_at: z.string(),
      used_at: z.string().nullable(),
      status: z.enum(["unused", "verifying", "used", "expired", "revoked"]),
    })
    .nullable(),
  created_at: z.string(),
  completed_at: z.string().nullable(),
  cancelled_at: z.string().nullable(),
});
export type OrganizationReservation = z.infer<typeof reservationSchema>;

export const reservationStatuses: Record<OrganizationReservation["status"], string> = {
  pending: "作成待ち",
  completed: "作成済み",
  cancelled: "取り消し",
};
export const inviteStatuses: Record<
  NonNullable<OrganizationReservation["invite"]>["status"],
  string
> = {
  unused: "未使用",
  verifying: "メール認証待ち",
  used: "使用済み",
  expired: "期限切れ",
  revoked: "失効",
};

export const defaultOrganizationName = "（表示名）の組織";

export const reservationKeys = {
  all: [...adminKeys.all, "organization-reservations"] as const,
  list: (query: string) => [...reservationKeys.all, "list", query] as const,
  detail: (id: number) => [...reservationKeys.all, id] as const,
};

const one = (reply: unknown) => z.object({ data: reservationSchema }).parse(reply).data;

export async function fetchReservations(query: string) {
  return z
    .object({ data: z.array(reservationSchema), meta: adminMetaSchema })
    .parse(await apiRequest(`${path}${query}`));
}

export async function fetchReservation(id: number) {
  return one(await apiRequest(`${path}/${id}`));
}

export type InviteInput = { email?: string; expires_at?: string };

export async function createReservation(
  input: InviteInput & {
    admin_name: string;
    organization_name?: string;
    ai_usage_policy_id: number;
    audio_only_uploads: boolean;
  },
) {
  return one(await apiRequest(path, { method: "POST", body: input }));
}

export async function cancelReservation(id: number) {
  return one(await apiRequest(`${path}/${id}/cancel`, { method: "POST" }));
}

export async function reissueInvite(id: number, input: InviteInput) {
  return one(
    await apiRequest(`${path}/${id}/invites`, { method: "POST", body: input }),
  );
}
