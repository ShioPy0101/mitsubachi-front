import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { Button } from "../components/Button";
import {
  fetchXTwitterAvailability,
  startXTwitterAuthentication,
  xTwitterKeys,
} from "./xTwitterApi";

/**
 * X の認可画面へ移動するボタン。inviteCode を渡すと、未登録のアカウントでは新規登録になる。
 * サーバーに X の認証情報が無い環境や、確認できない間は何も出さない。
 */
export function XTwitterButton({ inviteCode }: { inviteCode?: string }) {
  const availability = useQuery({
    queryKey: xTwitterKeys.availability,
    queryFn: ({ signal }) => fetchXTwitterAvailability(signal),
    retry: false,
  });
  const start = useMutation({
    mutationFn: () => startXTwitterAuthentication(inviteCode),
    onSuccess: (url) => window.location.assign(url),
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
  if (!availability.data) return null;
  return (
    <div className="form-stack">
      <Button
        type="button"
        variant="secondary"
        // 移動が始まるまで画面は残るので、成功した後も二重に押せないようにする。
        loading={start.isPending || start.isSuccess}
        onClick={() => start.mutate()}
      >
        {inviteCode ? "Xで登録" : "Xでログイン"}
      </Button>
      <small className="field-hint">
        Xから取得するのは、ユーザーID・ユーザー名・表示名だけです。
      </small>
      {start.isError && (
        <p className="field-error" role="alert">
          {start.error.message}
        </p>
      )}
    </div>
  );
}
