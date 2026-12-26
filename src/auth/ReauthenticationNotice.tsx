import { Link } from "react-router-dom";

/** もう一度ログインして、ユーザー情報の画面へ戻るための案内。 */
export function ReauthenticationNotice({ action }: { action: string }) {
  return (
    <div className="notice-panel" role="alert">
      <p>
        {action}
        には、もう一度ログインしてください。ログインすると、この画面に戻ります。
      </p>
      <Link
        className="button button-secondary"
        to="/sign-in"
        state={{ from: { pathname: "/settings/user" } }}
      >
        ログインする
      </Link>
    </div>
  );
}
