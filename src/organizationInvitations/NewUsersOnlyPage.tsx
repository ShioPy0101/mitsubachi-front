import { Link } from "react-router-dom";

/** 公開の招待リンクをログイン中の人が開いたときの案内。新規の利用者しか使えないので、承諾の操作は出さない。 */
export function NewUsersOnlyPage() {
  return (
    <main className="state-page">
      <h1>新規登録専用のリンクです</h1>
      <p>
        この招待リンクは、アカウントをお持ちでない方の新規登録用です。登録済みのアカウントでは、新しい組織を作成できません。
      </p>
      <Link to="/drive">ドライブへ</Link>
    </main>
  );
}
