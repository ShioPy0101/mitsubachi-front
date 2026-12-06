import { apiFetch } from "../api/client";

const maxBytes = 32 * 1024 * 1024;
const maxSeconds = 300;
export const browserSampleRate = 16000;
const limitMessage = "ブラウザで解析できる音声は32 MBかつ5分までです。";

async function loadAudio(organizationId: number, itemId: number, signal: AbortSignal) {
  const response = await apiFetch(
    `/api/v1/organizations/${organizationId}/drive_items/${itemId}/stream`,
    { signal },
  );
  if (!response.ok || !response.body) throw new Error("素材を取得できませんでした。");
  const reader = response.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new Error(limitMessage);
      parts.push(new Uint8Array(value));
    }
    return new Blob(parts, { type: response.headers.get("Content-Type") ?? "" });
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function checkDuration(blob: Blob, signal: AbortSignal) {
  const url = URL.createObjectURL(blob);
  const audio = new Audio();
  let abort: (() => void) | undefined;
  try {
    audio.preload = "metadata";
    await new Promise<void>((resolve, reject) => {
      signal.throwIfAborted();
      audio.onloadedmetadata = () => resolve();
      audio.onerror = () =>
        reject(new Error("この音声を端末でデコードできませんでした。"));
      abort = () => reject(new DOMException("Speech detection canceled", "AbortError"));
      signal.addEventListener("abort", abort, { once: true });
      audio.src = url;
    });
    if (
      !Number.isFinite(audio.duration) ||
      audio.duration <= 0 ||
      audio.duration > maxSeconds
    ) {
      throw new Error(limitMessage);
    }
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
  }
}

export async function decodeBrowserAudio(
  organizationId: number,
  source: { file?: File; itemId?: number },
  signal: AbortSignal,
) {
  const blob =
    source.file ??
    (source.itemId === undefined
      ? null
      : await loadAudio(organizationId, source.itemId, signal));
  if (!blob?.size || blob.size > maxBytes) throw new Error(limitMessage);
  await checkDuration(blob, signal);
  const bytes = await blob.arrayBuffer();
  const checksum = await crypto.subtle.digest("SHA-256", bytes);
  signal.throwIfAborted();

  const context = new OfflineAudioContext(1, 1, browserSampleRate);
  const audio = await context.decodeAudioData(bytes);
  signal.throwIfAborted();
  if (audio.duration <= 0 || audio.duration > maxSeconds) throw new Error(limitMessage);
  return { audio, checksum };
}
