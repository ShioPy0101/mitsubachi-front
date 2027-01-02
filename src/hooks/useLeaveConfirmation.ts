import { useEffect } from "react";

/** 進行中の処理がある間、タブを閉じる操作や再読み込みの前に、ブラウザの確認を出す。 */
export function useLeaveConfirmation(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const confirmLeave = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", confirmLeave);
    return () => window.removeEventListener("beforeunload", confirmLeave);
  }, [active]);
}
