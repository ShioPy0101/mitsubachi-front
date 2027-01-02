import { useSyncExternalStore } from "react";

/** Chrome 系のブラウザだけが送る。TypeScript の標準の型には無い。 */
type InstallPromptEvent = Event & {
  prompt: () => Promise<{ outcome: "accepted" | "dismissed" }>;
};

let promptEvent: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function setPromptEvent(event: InstallPromptEvent | null) {
  promptEvent = event;
  listeners.forEach((listener) => listener());
}

/** 画面を開いた直後に一度だけ届くので、設定の画面を開く前から受け取っておく。 */
export function watchInstallPrompt() {
  window.addEventListener("beforeinstallprompt", (event) => {
    // ブラウザが自動で出す案内を止め、利用者が設定の画面で選んだときだけ出す。
    event.preventDefault();
    setPromptEvent(event as InstallPromptEvent);
  });
  window.addEventListener("appinstalled", () => setPromptEvent(null));
}

/** インストールの確認を出す関数。今のブラウザで出せなければ null。 */
export function useInstallPrompt() {
  const event = useSyncExternalStore(subscribe, () => promptEvent);
  if (!event) return null;
  return async () => {
    // 1つのイベントで出せるのは一度だけ。
    setPromptEvent(null);
    await event.prompt();
  };
}

export function isInstalledApp() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    // iOS のホーム画面のアプリ。
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iPadOS の Safari は Mac と名乗るので、タッチ操作の有無で見分ける。 */
export function isAppleMobile() {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1)
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
