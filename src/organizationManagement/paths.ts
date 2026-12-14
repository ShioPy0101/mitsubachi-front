export const organizationManagementHome = "/organization-management";

export function organizationManagementPath(organizationId: number) {
  return `${organizationManagementHome}/organizations/${organizationId}`;
}
