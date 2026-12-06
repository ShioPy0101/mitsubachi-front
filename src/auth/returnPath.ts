export const AUTH_RETURN_PATH_KEY = "mitsubachi.auth.returnPath";

const invitationPath = /^\/organization-invitations\/[\w.-]+$/;
const aiMaterialsPath = /^\/organizations\/[1-9]\d*\/ai-materials(?:\/[1-9]\d*)?$/;

export function authReturnPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return invitationPath.test(value) || aiMaterialsPath.test(value) ? value : null;
}

export function aiMaterialsReturnPath(pathname: string): string | null {
  return aiMaterialsPath.test(pathname) ? pathname : null;
}
