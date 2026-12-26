import { z } from "zod";

export const organizationSchema = z.object({
  id: z.number(),
  name: z.string(),
});

export const membershipSchema = z.object({
  organization: organizationSchema,
  role: z.enum(["member", "organization_admin"]),
  status: z.enum(["invited", "active", "suspended", "left", "removed"]),
  joined_at: z.string().nullable().optional(),
});

export const organizationInvitationSchema = z.object({
  token: z.string(),
  // tenant_creation は、承諾するとこの名前の組織を作り、本人を管理者にする招待。まだ id が無い。
  // self_service_signup は、複数の新規利用者がそれぞれの組織を作る公開のリンク。登録済みの利用者は使えない。
  kind: z
    .enum(["membership", "tenant_creation", "self_service_signup"])
    .default("membership"),
  // self_service_signup だけ。登録に使える認証方式。
  registration_method: z.enum(["any", "email", "discord"]).optional(),
  organization: z.object({ id: z.number().nullable(), name: z.string().nullable() }),
  invited_by: z
    .object({
      id: z.number(),
      display_name: z.string(),
      email: z.string().nullable(),
    })
    .nullable()
    .optional(),
  email: z.string().nullable().optional(),
  role: z.enum(["member", "organization_admin"]),
  // null は期限なし（公開のリンクだけ）。
  expires_at: z.string().nullable(),
  accepted_at: z.string().nullable().optional(),
  revoked_at: z.string().nullable().optional(),
});

const userFields = z.object({
  id: z.number(),
  // null は、Discord で登録してメールアドレスをまだ登録していない利用者。
  email: z.string().nullable(),
  discord_username: z.string().nullable().optional(),
  pending_email: z.string().nullable().optional(),
  name: z.string().nullable().optional(),
  display_name: z.string().nullable().optional(),
  role: z.enum(["member", "organization_admin", "system_admin"]),
  suspended: z.boolean().optional().default(false),
  organization_id: z.number().nullable().optional(),
  organization_name: z.string().nullable().optional(),
  organization: organizationSchema.nullable().optional(),
  system_admin: z.boolean().optional(),
  memberships: z.array(membershipSchema).optional().default([]),
});

export const userSchema = userFields.transform((user) => ({
  ...user,
  organization:
    user.organization ??
    (typeof user.organization_id === "number" && user.organization_name
      ? { id: user.organization_id, name: user.organization_name }
      : user.organization),
}));

export const meSchema = z.union([
  z
    .object({
      data: userSchema,
      user: z.object({ system_admin: z.boolean().optional() }).optional(),
      memberships: z.array(membershipSchema).optional(),
    })
    .transform(({ data, user, memberships }) => ({
      user: {
        ...data,
        system_admin: user?.system_admin ?? data.system_admin,
        memberships: memberships ?? data.memberships,
      },
    })),
  z
    .object({
      user: userFields.partial({ role: true }),
      memberships: z.array(membershipSchema).optional(),
    })
    .transform(({ user, memberships }) => ({
      user: userSchema.parse({
        ...user,
        role: user.role ?? "member",
        memberships: memberships ?? user.memberships,
      }),
    })),
]);

const breadcrumbSchema = z.object({
  id: z.number().nullable(),
  name: z.string(),
});

export const driveItemSchema = z.object({
  id: z.number(),
  organization_id: z.number().optional(),
  owner_user_id: z.number().nullable().optional(),
  owner_display_name: z.string().nullable().optional(),
  parent_id: z.number().nullable().optional(),
  parent_name: z.string().nullable().optional(),
  name: z.string(),
  item_type: z.enum(["file", "directory"]),
  extension: z.string().nullable().optional(),
  content_type: z.string().nullable().optional(),
  file_size: z.number().nullable().optional(),
  deleted_at: z.string().nullable().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
  ai_collection_pending: z.boolean().optional(),
  breadcrumbs: z.array(breadcrumbSchema).optional(),
  tags: z
    .array(
      z.object({
        id: z.number(),
        name: z.string(),
        source: z.enum(["manual", "automatic"]),
      }),
    )
    .optional(),
});

export const driveItemsSchema = z.array(driveItemSchema);

export const driveItemNameCheckSchema = z.object({
  available: z.boolean(),
  name: z.string(),
  filename: z.string(),
  parent_id: z.number().nullable(),
  extension: z.string().nullable(),
  conflict: z
    .object({
      field: z.string().optional(),
      conflicting_name: z.string().optional(),
      duplicate_kind: z.string().optional(),
      suggested_name: z.string().optional(),
      suggested_filename: z.string().optional(),
    })
    .nullable(),
});

export const adminMetaSchema = z.object({
  current_page: z.number(),
  per_page: z.number(),
  total_pages: z.number(),
  total_count: z.number(),
});

export const adminListSchema = <T extends z.ZodTypeAny>(item: T) =>
  z.object({
    data: z.array(item),
    meta: adminMetaSchema,
  });

export type Membership = z.infer<typeof membershipSchema>;
export type OrganizationInvitation = z.infer<typeof organizationInvitationSchema>;
export type CurrentUser = z.infer<typeof userSchema>;
export type DriveItem = z.infer<typeof driveItemSchema>;
export type AdminMeta = z.infer<typeof adminMetaSchema>;

export const groupMemberSchema = z.object({
  id: z.number(),
  display_name: z.string(),
  role: z.enum(["member", "organization_admin", "system_admin"]),
  joined_at: z.string().optional(),
  suspended: z.boolean(),
});

export const groupSchema = z.object({
  id: z.number(),
  name: z.string(),
  description: z.string().nullable().optional(),
  member_count: z.number(),
  current_user_role: z.enum(["member", "organization_admin", "system_admin"]),
  members: z.array(groupMemberSchema),
});

export const groupResponseSchema = z.object({ data: groupSchema });
export const driveSearchResponseSchema = z.object({
  data: z.array(driveItemSchema),
  meta: adminMetaSchema,
});

export type Group = z.infer<typeof groupSchema>;
