import { useSyncExternalStore } from "react";

/**
 * ほかのアプリの「共有」から受け取ったファイル。中身は端末に保存せず、この画面を開いている間だけ参照を持つ。
 * ログインの前に届いても、同じ画面でログインすれば続けられる。
 */
let sharedFiles: File[] | null = null;
const listeners = new Set<() => void>();

function setSharedFiles(files: File[] | null) {
  sharedFiles = files;
  listeners.forEach((listener) => listener());
}

/** Service Worker が共有を受けて開いた画面なら、ファイルを受け取る。 */
export function receiveSharedFiles() {
  if (!new URLSearchParams(window.location.search).has("shared-files")) return;
  const container = navigator.serviceWorker;
  container.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
    const files = (data as { sharedFiles?: unknown } | null)?.sharedFiles;
    if (Array.isArray(files))
      setSharedFiles(files.filter((file): file is File => file instanceof File));
  });
  container.startMessages();
  container.controller?.postMessage({ type: "take-shared-files" });
}

/** null は共有を受けていないこと、空は受け取りに失敗したことを表す。 */
export function useSharedFiles() {
  return useSyncExternalStore(subscribe, () => sharedFiles);
}

export function clearSharedFiles() {
  setSharedFiles(null);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
