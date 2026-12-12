import type { CurrentUser } from "../api/schemas";

export function canUseSystemAdmin(user: CurrentUser | null) {
  return user?.system_admin ?? user?.role === "system_admin";
}
