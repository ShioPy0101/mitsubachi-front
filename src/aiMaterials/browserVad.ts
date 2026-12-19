import { apiFetch } from "../api/client";
import { BrowserTranscriptionError } from "./browserTranscription";
import { fallbackAudioLimits, formatAudioBytes, type AudioLimits } from "./audioLimits";
import type { AudioWaveform } from "./waveformPeaks";

export type VadLimits = Pick<
  AudioLimits,
  "max_source_bytes" | "max_source_duration_ms" | "max_segments"
>;

// schema_version 2 は同じ推論の発話フレーム（voiced_frames）を加える。素材の区間（segments）は変わらない。
export type BrowserVadResult = {
  schema_version: 2;
  method: "browser";
  model: "silero-vad-legacy";
  duration_ms: number;
  speech_ms: number;
  segment_count: number;
  segments: [number, number][];
  voiced_frames: string;
  source_sha256: string;
};

type VadOutput = { result: BrowserVadResult; waveform: AudioWaveform };
export type VadRequest = { file: File; maxDurationMs: number; maxSegments: number };
type WorkerReply =
  VadOutput | { error: string } | { progress: string } | { advanced: true };

export async function detectBrowserSpeech(
  organizationId: number,
  source: { file?: File; itemId?: number },
  signal: AbortSignal,
  onProgress?: (message: string) => void,
  limits: VadLimits = fallbackAudioLimits,
): Promise<VadOutput> {
  const tooLarge = `音声素材は${formatAudioBytes(limits.max_source_bytes)}までです。`;
  if (source.file) return runWorker(source.file, signal, limits, tooLarge, onProgress);
  if (source.itemId === undefined) throw new Error("音声素材がありません。");
  if (!navigator.storage?.getDirectory) {
    throw new Error("このブラウザでは既存素材の一時保存を利用できません。");
  }

  onProgress?.("音声を端末に一時保存しています。");
  const download = new AbortController();
  const transferSignal = AbortSignal.any([signal, download.signal]);
  let watchdog: ReturnType<typeof setTimeout>;
  const markReceived = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      download.abort(
        new BrowserTranscriptionError("発話検出用の音声の取得が進行しませんでした。", {
          stage: "vad",
          code: "no_progress",
        }),
      );
    }, 90_000);
  };
  let cancelTransfer: () => void = () => {};
  const canceled = new Promise<never>((_, reject) => {
    cancelTransfer = () => {
      const reason: unknown = transferSignal.reason;
      reject(
        reason instanceof Error ? reason : new DOMException("Canceled", "AbortError"),
      );
    };
    if (transferSignal.aborted) cancelTransfer();
    else transferSignal.addEventListener("abort", cancelTransfer, { once: true });
  });
  const prepare = async () => {
    transferSignal.throwIfAborted();
    const root = await navigator.storage.getDirectory();
    transferSignal.throwIfAborted();
    const temporaryName = `mitsubachi-vad-${crypto.randomUUID()}`;
    const remove = () => {
      void root.removeEntry(temporaryName).catch(() => undefined);
    };
    try {
      const handle = await root.getFileHandle(temporaryName, { create: true });
      transferSignal.throwIfAborted();
      const response = await apiFetch(
        `/api/v1/organizations/${organizationId}/drive_items/${source.itemId}/stream`,
        { signal: transferSignal, cache: "no-store" },
      );
      if (!response.ok || !response.body)
        throw new Error("素材を取得できませんでした。");
      let size = 0;
      await response.body
        .pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              size += chunk.byteLength;
              if (size > limits.max_source_bytes) throw new Error(tooLarge);
              if (!transferSignal.aborted) markReceived();
              controller.enqueue(chunk);
            },
          }),
        )
        .pipeTo(await handle.createWritable(), { signal: transferSignal });
      const file = await handle.getFile();
      transferSignal.throwIfAborted();
      return { file, remove };
    } catch (error) {
      remove();
      throw error;
    }
  };
  markReceived();
  const local = await Promise.race([canceled, prepare()]).finally(() => {
    clearTimeout(watchdog);
    transferSignal.removeEventListener("abort", cancelTransfer);
  });
  try {
    return await runWorker(local.file, signal, limits, tooLarge, onProgress);
  } finally {
    // OPFS の削除完了は、検出結果をサーバーに保存する条件にしない。
    local.remove();
  }
}

function runWorker(
  file: File,
  signal: AbortSignal,
  limits: VadLimits,
  tooLarge: string,
  onProgress?: (message: string) => void,
): Promise<VadOutput> {
  signal.throwIfAborted();
  if (!file.size || file.size > limits.max_source_bytes) throw new Error(tooLarge);
  let worker: Worker;
  try {
    worker = new Worker(new URL("./browserVad.worker.ts", import.meta.url), {
      type: "module",
    });
  } catch {
    throw new BrowserTranscriptionError("発話検出Workerを起動できませんでした。", {
      stage: "vad",
      code: "worker_error",
    });
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let lastPhase = "発話検出Workerを起動しています。";
    let watchdog: ReturnType<typeof setTimeout>;
    const cancel = () =>
      finish(() => reject(new DOMException("Speech detection canceled", "AbortError")));
    // 長い録音も順に読むのでメモリは増えないが、時間は長さに比例する。止まった処理は
    // 進行の監視（90秒）が先に検出する。
    const timeout = setTimeout(
      () => fail("発話区間の検出が時間内に完了しませんでした。", "deadline"),
      45 * 60_000,
    );
    const finish = (complete: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearTimeout(watchdog);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      complete();
    };
    const fail = (
      message: string,
      code:
        | "deadline"
        | "no_progress"
        | "inference_error"
        | "worker_error"
        | "message_error",
    ) =>
      finish(() =>
        reject(new BrowserTranscriptionError(message, { stage: "vad", code })),
      );
    const watchProgress = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(
        () =>
          fail(
            `発話検出が進行しなかったため中断しました。停止時の状態：${lastPhase}`,
            "no_progress",
          ),
        90_000,
      );
    };
    watchProgress();
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = (event) => {
      event.preventDefault();
      fail("発話検出Workerが異常終了しました。", "worker_error");
    };
    worker.onmessageerror = () =>
      fail("発話検出Workerの応答を読み取れませんでした。", "message_error");
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if (!data || typeof data !== "object") {
        fail("発話検出Workerの応答を読み取れませんでした。", "message_error");
      } else if ("progress" in data) {
        lastPhase = data.progress;
        onProgress?.(data.progress);
        watchProgress();
      } else if ("advanced" in data) {
        watchProgress();
      } else if ("result" in data) {
        finish(() => resolve(data));
      } else {
        fail(data.error, "inference_error");
      }
    };
    try {
      const request: VadRequest = {
        file,
        maxDurationMs: limits.max_source_duration_ms,
        maxSegments: limits.max_segments,
      };
      worker.postMessage(request);
    } catch {
      fail("音声を発話検出Workerに送信できませんでした。", "message_error");
    }
  });
}
