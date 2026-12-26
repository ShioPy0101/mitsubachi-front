import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";

/**
 * 招待リンクの `?invite=` を受け取り、アドレスバーと履歴から消す。
 *
 * コードはこの画面の state にだけ置き、ブラウザの保存領域には書かない。ほかの画面へ移ると画面と一緒に消えるので、
 * 再読み込みした後や「戻る」で戻ったときは null になる。
 */
export function useInviteCode() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const received = params.get("invite");
  const [code, setCode] = useState(received || null);
  // 画面を開いたまま、別の招待リンクへ移動したとき。
  if (received && received !== code) setCode(received);

  // router の側にも残さないよう、history を直接書き換えずに router で移動する。
  useEffect(() => {
    if (received !== null) void navigate({ search: "" }, { replace: true });
  }, [navigate, received]);

  // Discord などの外部へ移ると、ブラウザが画面を丸ごと残し（bfcache）、「戻る」で state ごと復元することがある。
  // 残される前に描画まで終わらせるため、flushSync で消す。
  useEffect(() => {
    const discard = () => flushSync(() => setCode(null));
    window.addEventListener("pagehide", discard);
    return () => window.removeEventListener("pagehide", discard);
  }, []);

  return code;
}
