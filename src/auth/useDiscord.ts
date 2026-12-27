import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { discordKeys, fetchDiscordAvailability } from "./discordApi";

/**
 * サーバーで Discord による認証を使えるか。確認中は undefined。
 * 確認できなければ使えないものとして扱い、メールアドレスでの認証を妨げない。
 */
export function useDiscordAvailability() {
  const { data, isError } = useQuery({
    queryKey: discordKeys.availability,
    queryFn: ({ signal }) => fetchDiscordAvailability(signal),
    retry: false,
  });
  // 取得済みなら、再確認に失敗しても使い続ける。false に戻すと、Discord を選んだ人の選択が消える。
  return data ?? (isError ? false : undefined);
}

/** Discord の認可画面へ移動する。requestUrl は、ログイン・新規登録・連携のどれかを始めて URL を受け取る。 */
export function useDiscordRedirect<T = void>(
  requestUrl: (input: T) => Promise<string>,
  options: { onError?: (error: Error) => void } = {},
) {
  const start = useMutation({
    mutationFn: (input: T) => requestUrl(input),
    // 送った値には招待コードが入ることがある。画面を離れた後もキャッシュに残さない。
    gcTime: 0,
    onSuccess: (url) => window.location.assign(url),
    onError: options.onError,
  });
  // Discord の画面から「戻る」で戻ると、押した直後の状態のまま表示されることがある。もう一度押せるようにする。
  const { reset } = start;
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) reset();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [reset]);
  return start;
}
