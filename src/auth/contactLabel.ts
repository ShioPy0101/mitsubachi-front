/** 利用者を見分けるための表示。Discord で登録した利用者にはメールアドレスが無いので、Discord のユーザー名を示す。 */
export function contactLabel(user: {
  email: string | null;
  discord_username?: string | null;
}) {
  if (user.email) return user.email;
  return user.discord_username ? `Discord: @${user.discord_username}` : "未登録";
}
