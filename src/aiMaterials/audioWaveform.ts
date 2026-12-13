import { streamUrl } from "../drive/api";
import type { AudioWaveform } from "./waveformPeaks";

export const audioWaveformKey = (org: number, job: number, actor?: number) =>
  ["audio-waveform", org, actor, job] as const;

export function formatAudioTime(ms: number, precision = 1) {
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / (precision ? 100 : 1000));
  const formatted = (seconds / (precision ? 10 : 1))
    .toFixed(precision)
    .padStart(precision ? 4 : 2, "0");
  return `${minutes}:${formatted}`;
}

export async function loadAudioWaveform(
  org: number | null,
  source: number,
  signal: AbortSignal,
  preview?: { durationMs: number; size: number | null | undefined },
) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./audioWaveform.worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise<AudioWaveform>((resolve, reject) => {
    const finish = (error?: Error | DOMException, waveform?: AudioWaveform) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      worker.terminate();
      if (waveform) resolve(waveform);
      else reject(error ?? new Error("波形を取得できませんでした。"));
    };
    const abort = () => finish(new DOMException("Aborted", "AbortError"));
    const timeout = setTimeout(() => finish(), 120_000);
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () => finish();
    worker.onmessage = ({ data }: MessageEvent<{ waveform?: AudioWaveform }>) =>
      finish(undefined, data.waveform);
    try {
      worker.postMessage({ url: streamUrl(org, source), preview });
    } catch (error) {
      finish(error instanceof Error ? error : undefined);
    }
  });
}
