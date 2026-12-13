import type { CurrentUser } from "../api/schemas";

export function selectedOrganizationIdFor(pathname: string, user: CurrentUser | null) {
  const match = /^\/organizations\/(\d+)(?:\/|$)/.exec(pathname);
  if (match) return Number(match[1]);

  const storedOrganizationId = Number(
    window.localStorage.getItem("mitsubachi.currentOrganizationId"),
  );
  if (
    Number.isFinite(storedOrganizationId) &&
    user?.memberships.some(
      (membership) =>
        membership.status === "active" &&
        membership.organization.id === storedOrganizationId,
    )
  ) {
    return storedOrganizationId;
  }

  return (
    user?.memberships.find((membership) => membership.status === "active")?.organization
      .id ?? null
  );
}
