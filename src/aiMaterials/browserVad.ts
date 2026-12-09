import { apiFetch } from "../api/client";
import type { AudioWaveform } from "./waveformPeaks";

export const maxVadBytes = 100 * 1024 * 1024;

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

type VadOutput = { result: BrowserVadResult; waveform: AudioWaveform };
type WorkerReply = VadOutput | { error: string };

export async function detectBrowserSpeech(
  organizationId: number,
  source: { file?: File; itemId?: number },
  signal: AbortSignal,
): Promise<VadOutput> {
  if (source.file) return runWorker(source.file, signal);
  if (source.itemId === undefined) throw new Error("音声素材がありません。");
  if (!navigator.storage?.getDirectory) {
    throw new Error("このブラウザでは既存素材の一時保存を利用できません。");
  }

  // Drive の認可付きレスポンスを一度だけ取得し、全体をメモリへ保持せず端末内に一時保存する。
  const root = await navigator.storage.getDirectory();
  const temporaryName = `mitsubachi-vad-${crypto.randomUUID()}`;
  const handle = await root.getFileHandle(temporaryName, { create: true });
  try {
    const response = await apiFetch(
      `/api/v1/organizations/${organizationId}/drive_items/${source.itemId}/stream`,
      { signal },
    );
    if (!response.ok || !response.body) throw new Error("素材を取得できませんでした。");
    let size = 0;
    await response.body
      .pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            size += chunk.byteLength;
            if (size > maxVadBytes) throw new Error("音声素材は100 MBまでです。");
            controller.enqueue(chunk);
          },
        }),
      )
      .pipeTo(await handle.createWritable(), { signal });
    return await runWorker(await handle.getFile(), signal);
  } finally {
    await root.removeEntry(temporaryName).catch(() => undefined);
  }
}

function runWorker(file: File, signal: AbortSignal): Promise<VadOutput> {
  signal.throwIfAborted();
  if (!file.size || file.size > maxVadBytes)
    throw new Error("音声素材は100 MBまでです。");
  const worker = new Worker(new URL("./browserVad.worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise((resolve, reject) => {
    const cancel = () =>
      finish(() => reject(new DOMException("Speech detection canceled", "AbortError")));
    const timeout = setTimeout(
      () =>
        finish(() => reject(new Error("発話区間の検出が時間内に完了しませんでした。"))),
      15 * 60_000,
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
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if ("result" in data) finish(() => resolve(data));
      else finish(() => reject(new Error(data.error)));
    };
    worker.postMessage(file);
  });
}
