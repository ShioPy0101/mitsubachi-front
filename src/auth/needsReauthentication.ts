import { ApiError } from "../api/errors";

/** ログインの手段を変える操作で、サーバーが直前のログインを求めたか。 */
export function needsReauthentication(error: unknown) {
  return error instanceof ApiError && error.code === "reauthentication_required";
}
