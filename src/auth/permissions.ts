import type { CurrentUser } from "../api/schemas";

export function canUseSystemAdmin(user: CurrentUser | null) {
  return user?.system_admin ?? user?.role === "system_admin";
}

export function canManageOrganization(
  user: CurrentUser | null,
  organizationId?: number,
) {
  return (
    canUseSystemAdmin(user) ||
    !!user?.memberships.some(
      (membership) =>
        membership.role === "organization_admin" &&
        membership.status === "active" &&
        (organizationId === undefined || membership.organization.id === organizationId),
    )
  );
}
