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

/**
 * 画面を離れると止まる処理があるか。利用者が画面を移す操作をしていないのに移す前に確かめる。
 * 閉じるときの確認と同じ問い合わせを送り、処理ごとの判断を二重に持たない。ブラウザの確認は出ない。
 */
export function hasUnfinishedWork() {
  return !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
}
