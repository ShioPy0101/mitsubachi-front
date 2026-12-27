import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";

import { decodeRef, type ReferralElement } from "./referral";

export type ReceivedInvite =
  | {
      code: string;
      /** 紹介リンクの経路。従来の招待リンクなら undefined。 */
      route?: ReferralElement[];
    }
  /** 読み取れない紹介リンク。 */
  | "broken";

/** 紹介リンクの `#ref=` か、従来の招待リンクの `?invite=`。両方あれば、登録方法を絞る ref に従う。 */
function parse(ref: string | null, code: string | null): ReceivedInvite | null {
  if (ref !== null) return decodeRef(ref) ?? "broken";
  return code ? { code } : null;
}

/**
 * 招待リンクのコードと紹介の経路を受け取り、アドレスバーと履歴から消す。
 *
 * この画面の state にだけ置き、ブラウザの保存領域には書かない。ほかの画面へ移ると画面と一緒に消えるので、
 * 再読み込みした後や「戻る」で戻ったときは null になる。
 */
export function useInviteCode() {
  const { search, hash } = useLocation();
  const navigate = useNavigate();
  const ref = new URLSearchParams(hash.slice(1)).get("ref");
  const code = new URLSearchParams(search).get("invite");
  const received = ref !== null || code !== null ? search + hash : null;
  const [last, setLast] = useState(received);
  const [invite, setInvite] = useState(() => parse(ref, code));
  // 画面を開いたまま、別の招待リンクへ移動したとき。受け取った後に URL から消しただけなら、そのまま持ち続ける。
  if (received !== last) {
    setLast(received);
    const next = parse(ref, code);
    if (next) setInvite(next);
  }

  // router の側にも残さないよう、history を直接書き換えずに router で移動する。
  useEffect(() => {
    if (received !== null) void navigate({ search: "", hash: "" }, { replace: true });
  }, [navigate, received]);

  // Discord などの外部へ移ると、ブラウザが画面を丸ごと残し（bfcache）、「戻る」で state ごと復元することがある。
  // 残される前に描画まで終わらせるため、flushSync で消す。
  useEffect(() => {
    const discard = () => flushSync(() => setInvite(null));
    window.addEventListener("pagehide", discard);
    return () => window.removeEventListener("pagehide", discard);
  }, []);

  return invite;
}
