import type { AudioMode, AudioModel } from "./audioRunSettings";
import { decodeBrowserAudio } from "./browserAudio";

export type BrowserTranscriptionLanguage = "ja" | "en";
export type BrowserTranscriptionAttempt =
  "webgpu-turbo" | "webgpu-base" | "wasm" | "webgpu-tiny" | "wasm-tiny";
export type SpeechSegment = { start: number; end: number; text: string };
type WorkerTranscription = {
  model: string;
  transcription: string;
  segments?: SpeechSegment[];
};

const webgpuUnavailable = new Error("WebGPU adapter unavailable");

export type BrowserTranscription = {
  schema_version: 1;
  model: string;
  transcription: string;
  language: BrowserTranscriptionLanguage;
  transcription_segments?: SpeechSegment[];
  duration_ms: number;
  source_sha256: string;
};

export async function transcribeInBrowser(
  organizationId: number,
  driveItemId: number,
  language: BrowserTranscriptionLanguage,
  signal: AbortSignal,
  progress: (state: string) => void = () => {},
  settings?: {
    mode?: AudioMode;
    model?: AudioModel;
    onAttempt?: (attempt: BrowserTranscriptionAttempt) => void;
    session?: BrowserTranscriptionSession;
  },
): Promise<BrowserTranscription> {
  progress("分割済み音声を読み込んでいます。");
  const { audio, checksum } = await decodeBrowserAudio(
    organizationId,
    { itemId: driveItemId },
    signal,
  );
  const samples = new Float32Array(audio.length);
  for (let index = 0; index < audio.numberOfChannels; index += 1) {
    const channel = audio.getChannelData(index);
    for (let sample = 0; sample < samples.length; sample += 1) {
      samples[sample] += channel[sample] / audio.numberOfChannels;
    }
  }
  const result = await recognize(samples, language, signal, progress, settings);
  return {
    schema_version: 1,
    model: result.model,
    transcription: result.transcription,
    language,
    transcription_segments: result.segments,
    duration_ms: Math.round(audio.duration * 1000),
    source_sha256: Array.from(new Uint8Array(checksum), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join(""),
  };
}

async function recognize(
  samples: Float32Array,
  language: BrowserTranscriptionLanguage,
  signal: AbortSignal,
  progress: (state: string) => void,
  settings: Parameters<typeof transcribeInBrowser>[5],
): Promise<WorkerTranscription> {
  const attempts: BrowserTranscriptionAttempt[] =
    settings?.mode === "standard"
      ? []
      : settings?.model === "small"
        ? ["webgpu-tiny"]
        : settings?.model === "medium"
          ? ["webgpu-base"]
          : ["webgpu-turbo", "webgpu-base"];
  const ordered = settings?.session?.preferred(attempts, settings) ?? attempts;
  for (const attempt of ordered) {
    try {
      settings?.onAttempt?.(attempt);
      const result = await runWorker(
        attempt,
        samples,
        language,
        signal,
        progress,
        settings?.session,
      );
      settings?.session?.remember(attempt, settings);
      return result;
    } catch (error) {
      signal.throwIfAborted();
      if (error === webgpuUnavailable) break;
    }
  }
  const fallback = settings?.model === "small" ? "wasm-tiny" : "wasm";
  settings?.onAttempt?.(fallback);
  const result = await runWorker(
    fallback,
    samples,
    language,
    signal,
    progress,
    settings?.session,
  );
  settings?.session?.remember(fallback, settings);
  return result;
}

function createWorker() {
  return new Worker(new URL("./browserTranscription.worker.ts", import.meta.url), {
    type: "module",
  });
}

export class BrowserTranscriptionSession {
  private worker?: Worker;
  private attempt?: BrowserTranscriptionAttempt;
  private timer?: ReturnType<typeof setTimeout>;
  private last?: { key: string; attempt: BrowserTranscriptionAttempt };

  preferred(
    attempts: BrowserTranscriptionAttempt[],
    settings: Parameters<typeof transcribeInBrowser>[5],
  ) {
    if (
      !this.worker ||
      !this.last ||
      this.last.key !== `${settings?.mode}:${settings?.model}`
    )
      return attempts;
    if (this.last.attempt.startsWith("wasm")) return [];
    const index = attempts.indexOf(this.last.attempt);
    return index > 0 ? attempts.slice(index) : attempts;
  }

  remember(
    attempt: BrowserTranscriptionAttempt,
    settings: Parameters<typeof transcribeInBrowser>[5],
  ) {
    this.last = { key: `${settings?.mode}:${settings?.model}`, attempt };
  }

  acquire(attempt: BrowserTranscriptionAttempt) {
    clearTimeout(this.timer);
    if (this.attempt !== attempt) this.dispose();
    this.attempt = attempt;
    return (this.worker ??= createWorker());
  }

  retain() {
    this.timer = setTimeout(() => this.dispose(), 30_000);
  }

  dispose() {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = undefined;
  }
}

function runWorker(
  attempt: BrowserTranscriptionAttempt,
  samples: Float32Array,
  language: BrowserTranscriptionLanguage,
  signal: AbortSignal,
  progress: (state: string) => void,
  session?: BrowserTranscriptionSession,
): Promise<WorkerTranscription> {
  signal.throwIfAborted();
  // Transformers.js 3.8.1 は失敗した初期化・推論の Promise を保持するため、試行ごとに Worker を分ける。
  const worker = session?.acquire(attempt) ?? createWorker();
  return new Promise((resolve, reject) => {
    const abort = () =>
      finish(() => reject(new DOMException("Canceled", "AbortError")));
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(new Error("端末の文字起こしが時間内に完了しませんでした。")),
        ),
      300_000,
    );
    const finish = (result: () => void, reusable = false) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      worker.onmessage = null;
      worker.onerror = null;
      if (!session) worker.terminate();
      else if (reusable) session.retain();
      else session.dispose();
      result();
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () =>
      finish(() => reject(new Error("文字起こしWorkerを起動できませんでした。")));
    worker.onmessage = ({
      data,
    }: MessageEvent<
      Partial<WorkerTranscription> & {
        error?: string;
        progress?: string;
        webgpuUnavailable?: boolean;
      }
    >) => {
      if (data.progress) {
        progress(data.progress);
        return;
      }
      if (data.webgpuUnavailable) {
        finish(() => reject(webgpuUnavailable));
        return;
      }
      if (data.error || !data.model || data.transcription === undefined) {
        finish(() =>
          reject(new Error(data.error || "端末の解析結果を読み取れませんでした。")),
        );
        return;
      }
      const { transcription, model } = data;
      finish(() => resolve({ transcription, model, segments: data.segments }), true);
    };
    // WebGPU の失敗後にも同じ PCM を使えるよう、WASM の試行でのみ所有権を移す。
    try {
      worker.postMessage(
        { samples, language, attempt, reuse: Boolean(session) },
        attempt.startsWith("wasm") ? [samples.buffer] : [],
      );
    } catch (error) {
      finish(() => reject(error instanceof Error ? error : new Error(String(error))));
    }
  });
}
