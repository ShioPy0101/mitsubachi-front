import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  fetchXTwitterAvailability,
  startXTwitterAuthentication,
  xTwitterKeys,
} from "./xTwitterApi";

/**
 * サーバーで X による認証を使えるか。確認中は undefined。
 * 確認できなければ使えないものとして扱い、メールアドレスでの認証を妨げない。
 */
export function useXTwitterAvailability() {
  const { data, isError } = useQuery({
    queryKey: xTwitterKeys.availability,
    queryFn: ({ signal }) => fetchXTwitterAvailability(signal),
    retry: false,
  });
  return isError ? false : data;
}

/** X の認可画面へ移動する。招待コードを渡すと、未登録のアカウントでは新規登録になる。 */
export function useStartXTwitterAuthentication(options: {
  onError: (error: Error) => void;
}) {
  const start = useMutation({
    mutationFn: (inviteCode?: string) => startXTwitterAuthentication(inviteCode),
    onSuccess: (url) => window.location.assign(url),
    onError: options.onError,
  });
  // X の画面から「戻る」で戻ると、押した直後の状態のまま表示されることがある。もう一度押せるようにする。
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
