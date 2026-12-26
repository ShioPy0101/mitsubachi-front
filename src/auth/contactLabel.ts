/** 利用者を見分けるための表示。X で登録した利用者にはメールアドレスが無いので、X のユーザー名を示す。 */
export function contactLabel(user: {
  email: string | null;
  x_twitter_username?: string | null;
}) {
  if (user.email) return user.email;
  return user.x_twitter_username ? `X: @${user.x_twitter_username}` : "未登録";
}
