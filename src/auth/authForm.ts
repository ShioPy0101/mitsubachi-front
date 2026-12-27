import { ApiError } from "../api/errors";
import type { ReferralElement } from "./referral";

export type AuthFormProps = {
  /** 外に置いた招待コード欄から、Enter でこのフォームを送るときに指定する。 */
  id?: string;
  mode: "login" | "register";
  /** 送る招待コードを決める。ログインでは undefined、登録で使えるコードが無ければ null（送らない）。 */
  resolveInviteCode: () => string | null | undefined;
  /** 紹介リンクの経路。Discord での登録だけが送る。 */
  referralRoute?: ReferralElement[];
  /** 招待の問題を画面側で示したら true を返す。false なら、フォームが理由を示す。 */
  onInvitationError: (error: unknown) => boolean;
};

const unusableInvitationCodes = new Set([
  "invalid_invitation",
  "invitation_consumed",
  "invitation_exhausted",
  "invitation_expired",
  "invitation_method_not_allowed",
  "invitation_revoked",
]);

/** 入力を直しても登録できない、招待そのものの問題か。宛先と違うメールアドレスなどは含まない。 */
export function isUnusableInvitation(error: unknown): error is ApiError {
  return error instanceof ApiError && unusableInvitationCodes.has(error.code ?? "");
}
