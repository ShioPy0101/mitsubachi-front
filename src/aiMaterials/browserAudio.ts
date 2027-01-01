import { BlobSource, FLAC, Input, MP3, WAVE } from "mediabunny";
import { apiFetch } from "../api/client";
import { browserSampleRate } from "./browserSampleRate";

const maxBytes = 32 * 1024 * 1024;
const maxSeconds = 300;
const limitMessage = "ブラウザで解析できる音声は32 MBかつ5分までです。";

async function loadAudio(organizationId: number, itemId: number, signal: AbortSignal) {
  const response = await apiFetch(
    `/api/v1/organizations/${organizationId}/drive_items/${itemId}/stream`,
    { signal, cache: "no-store" },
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
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

async function checkDuration(blob: Blob, signal: AbortSignal) {
  // Blob のメタデータを直接読む。HTMLAudioElement の loadedmetadata 待ちが
  // 解決しない場合でも、別の再生・デコードパイプラインに処理を止められない。
  signal.throwIfAborted();
  const input = new Input({ formats: [MP3, WAVE, FLAC], source: new BlobSource(blob) });
  const abort = () => input.dispose();
  signal.addEventListener("abort", abort, { once: true });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error("この音声の形式を端末で読み取れませんでした。");
    const duration =
      (await track.getDurationFromMetadata()) ?? (await track.computeDuration());
    signal.throwIfAborted();
    if (!Number.isFinite(duration) || duration <= 0 || duration > maxSeconds)
      throw new Error(limitMessage);
  } finally {
    signal.removeEventListener("abort", abort);
    input.dispose();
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
