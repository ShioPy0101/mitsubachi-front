import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  fetchDiscordAvailability,
  startDiscordAuthentication,
  discordKeys,
} from "./discordApi";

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
  return isError ? false : data;
}

/** Discord の認可画面へ移動する。招待コードを渡すと、未登録のアカウントでは新規登録になる。 */
export function useStartDiscordAuthentication(options: {
  onError: (error: Error) => void;
}) {
  const start = useMutation({
    mutationFn: (inviteCode?: string) => startDiscordAuthentication(inviteCode),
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
