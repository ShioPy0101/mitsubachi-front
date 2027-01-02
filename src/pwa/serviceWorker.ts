/**
 * Service Worker を登録する。切り替わっても画面は再読み込みしない。
 * 再読み込みは、今までどおり利用者が「アップデートが完了しました。」の案内で選ぶ。
 */
export function registerServiceWorker() {
  // 開発中は Vite がファイルを差し替えるので、キャッシュを挟まない。
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      // 使えないブラウザや設定でも、通常の画面はそのまま動く。
      .catch(() => undefined);
  });
}
