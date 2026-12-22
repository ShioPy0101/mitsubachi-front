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

// 波形を読む。読み込み中は onProgress に途中までの波形（partial）を渡す。
// 長い録音は全体で数分かかるので、全体の制限時間ではなく、進まなくなった時間で打ち切る。
export async function loadAudioWaveform(
  org: number | null,
  source: number,
  signal: AbortSignal,
  onProgress?: (waveform: AudioWaveform) => void,
) {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./audioWaveform.worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise<AudioWaveform>((resolve, reject) => {
    let timeout: ReturnType<typeof setTimeout>;
    const finish = (error?: Error | DOMException, waveform?: AudioWaveform) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      worker.terminate();
      if (waveform) resolve(waveform);
      else reject(error ?? new Error("波形を取得できませんでした。"));
    };
    const wait = () => {
      clearTimeout(timeout);
      timeout = setTimeout(() => finish(), 60_000);
    };
    const abort = () => finish(new DOMException("Aborted", "AbortError"));
    wait();
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () => finish();
    worker.onmessage = ({
      data,
    }: MessageEvent<{ waveform?: AudioWaveform; progress?: AudioWaveform }>) => {
      if (data.progress) {
        wait();
        onProgress?.(data.progress);
      } else finish(undefined, data.waveform);
    };
    try {
      worker.postMessage({ url: streamUrl(org, source) });
    } catch (error) {
      finish(error instanceof Error ? error : undefined);
    }
  });
}
