import { apiFetch } from "../api/client";

export type BrowserVadResult = {
  schema_version: 1;
  method: "browser";
  model: "silero-vad-legacy";
  duration_ms: number;
  speech_ms: number;
  segment_count: number;
  segments: [number, number][];
  source_sha256: string;
};

const maxBytes = 32 * 1024 * 1024;
const maxSeconds = 300;
const sampleRate = 16000;
const limitMessage = "ブラウザで検出できる音声は32 MBかつ5分までです。";

export function supportsBrowserVad() {
  return (
    typeof Worker !== "undefined" &&
    typeof OfflineAudioContext !== "undefined" &&
    typeof WebAssembly !== "undefined" &&
    Boolean(globalThis.crypto?.subtle)
  );
}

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
  try {
    audio.preload = "metadata";
    await new Promise<void>((resolve, reject) => {
      signal.throwIfAborted();
      audio.onloadedmetadata = () => resolve();
      audio.onerror = () =>
        reject(new Error("この音声を端末でデコードできませんでした。"));
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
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
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
  }
}

export async function detectBrowserSpeech(
  organizationId: number,
  source: { file?: File; itemId?: number },
  signal: AbortSignal,
): Promise<BrowserVadResult> {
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

  const context = new OfflineAudioContext(1, 1, sampleRate);
  const audio = await context.decodeAudioData(bytes);
  signal.throwIfAborted();
  if (audio.duration <= 0 || audio.duration > maxSeconds) throw new Error(limitMessage);
  const samples = new Float32Array(audio.length);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, channel) =>
    audio.getChannelData(channel),
  );
  return runWorker(
    samples,
    channels,
    Math.round(audio.duration * 1000),
    checksum,
    signal,
  );
}

function runWorker(
  samples: Float32Array<ArrayBuffer>,
  channels: Float32Array[],
  duration: number,
  checksum: ArrayBuffer,
  signal: AbortSignal,
): Promise<BrowserVadResult> {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./browserVad.worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise((resolve, reject) => {
    const cancel = () => finish(() => reject(signal.reason));
    const timeout = setTimeout(
      () =>
        finish(() => reject(new Error("発話区間の検出が時間内に完了しませんでした。"))),
      120_000,
    );
    const finish = (complete: () => void) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      complete();
    };
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = () =>
      finish(() => reject(new Error("発話区間を検出できませんでした。")));
    worker.onmessage = (event: MessageEvent<{ segments?: [number, number][] }>) => {
      if (!event.data.segments) {
        finish(() => reject(new Error("発話区間を検出できませんでした。")));
        return;
      }
      const segments = event.data.segments;
      finish(() =>
        resolve({
          schema_version: 1,
          method: "browser",
          model: "silero-vad-legacy",
          duration_ms: duration,
          speech_ms: segments.reduce((total, [start, end]) => total + end - start, 0),
          segment_count: segments.length,
          segments,
          source_sha256: Array.from(new Uint8Array(checksum), (byte) =>
            byte.toString(16).padStart(2, "0"),
          ).join(""),
        }),
      );
    };
    // Web Audio owns the decoded buffers. Copy before transferring buffers to the worker.
    const pcm =
      channels.length === 1
        ? [channels[0].slice()]
        : channels.map((channel) => channel.slice());
    worker.postMessage({ samples, pcm, duration }, [
      samples.buffer,
      ...pcm.map(({ buffer }) => buffer),
    ]);
  });
}
