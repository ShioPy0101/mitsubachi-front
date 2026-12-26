import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * 認証に使う値（認可コードやメールのトークン）を URL から受け取り、アドレスバーと履歴から消す。
 * 開いた後に画面の共有や履歴から値が漏れないようにするため。
 *
 * React Router を通さずに書き換えるので、router が持つ値は残り、画面はそのまま処理を続けられる。
 */
export function useSecretSearchParams() {
  const [params] = useSearchParams();
  useEffect(() => {
    if (!window.location.search) return;
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);
  return params;
}
