import type { AudioMode, AudioModel } from "./audioRunSettings";
import { browserSampleRate } from "./browserSampleRate";
import { prepareRecognitionAudio } from "./recognitionAudio";

// 素材ファイルの上限（5分）と同じ長さまでを端末で文字起こしする。
const maxRangeMs = 300_000;

export type BrowserTranscriptionLanguage = "ja" | "en";
export type BrowserTranscriptionAttempt =
  "webgpu-turbo" | "webgpu-base" | "wasm" | "webgpu-tiny" | "wasm-tiny";
export type BrowserInferencePhase = "worker" | "adapter" | "model" | "inference";
export type BrowserInferenceProgress = {
  phase: BrowserInferencePhase;
  advanced?: boolean;
};
export type BrowserRunFailure = {
  stage: BrowserInferencePhase | "vad" | "audio" | "segments" | "save" | "lease";
  code:
    | "worker_error"
    | "message_error"
    | "no_progress"
    | "deadline"
    | "model_error"
    | "inference_error"
    | "invalid_output"
    | "audio_error"
    | "request_failed"
    | "incomplete_segments"
    | "lease_rejected";
  attempt?: BrowserTranscriptionAttempt;
  segment_id?: number;
};

export class BrowserTranscriptionError extends Error {
  constructor(
    message: string,
    readonly failure: BrowserRunFailure,
  ) {
    super(message);
    this.name = "BrowserTranscriptionError";
  }
}

type TraceContext = { fileId: number; jobId?: number; segmentNumber?: number };
type TraceDetails = TraceContext & {
  attempt?: BrowserTranscriptionAttempt;
  startedAt?: string;
  step?: string;
  phase?: BrowserRunFailure["stage"];
  code?: BrowserRunFailure["code"];
};

export function traceBrowserTranscription(event: string, details: TraceDetails) {
  const message = { ...details, event, at: new Date().toISOString() };
  if (details.code) console.warn("[audio-transcription]", message);
  else console.debug("[audio-transcription]", message);
}

const phaseLabels: Record<BrowserInferencePhase, string> = {
  worker: "文字起こしWorkerの起動",
  adapter: "実行環境の確認",
  model: "文字起こしモデルの初期化",
  inference: "端末での推論",
};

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
  timed_spans_complete?: boolean;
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
    jobId?: number;
    segmentNumber?: number;
    // 命名のみ：区間は端末に保存した元ファイルの範囲。driveItemId は元ファイル。
    range?: SourceRange;
  },
): Promise<BrowserTranscription> {
  progress("分割済み音声を読み込んでいます。");
  const trace = {
    fileId: driveItemId,
    jobId: settings?.jobId,
    segmentNumber: settings?.segmentNumber,
  };
  const decoded = settings?.range
    ? readRange(settings.range, signal)
    : readItem(organizationId, driveItemId, signal).then(({ audio, checksum }) => ({
        samples: mixDown(audio),
        durationMs: Math.round(audio.duration * 1000),
        sha256: Array.from(new Uint8Array(checksum), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join(""),
      }));
  const { samples, durationMs, sha256 } = await decoded.catch((error: unknown) => {
    signal.throwIfAborted();
    const failure = { stage: "audio", code: "audio_error" } as const;
    traceBrowserTranscription("failed", {
      ...trace,
      phase: failure.stage,
      code: failure.code,
    });
    throw new BrowserTranscriptionError(
      error instanceof Error ? error.message : "分割済み音声を読み込めませんでした。",
      failure,
    );
  });
  // 文字起こしは認識用に前処理した音声で行う（素材ファイル・元ファイルは変えない）。
  prepareRecognitionAudio(samples, browserSampleRate);
  const result = await recognize(samples, language, signal, progress, trace, settings);
  return {
    schema_version: 1,
    model: result.model,
    transcription: result.transcription,
    language,
    transcription_segments: result.segments,
    timed_spans_complete: true,
    duration_ms: durationMs,
    source_sha256: sha256,
  };
}

export type SourceRange = {
  file: Blob;
  sha256: string;
  startMs: number;
  endMs: number;
};

// 音声の読み取りは mediabunny を使い容量が大きいため、文字起こしを始めるときに読み込む。
async function readItem(organizationId: number, itemId: number, signal: AbortSignal) {
  const { decodeBrowserAudio } = await import("./browserAudio");
  signal.throwIfAborted();
  return decodeBrowserAudio(organizationId, { itemId }, signal);
}

async function readRange(
  { file, sha256, startMs, endMs }: SourceRange,
  signal: AbortSignal,
) {
  if (endMs - startMs > maxRangeMs)
    throw new Error("ブラウザで文字起こしできる区間は5分までです。");
  const { decodeSourceRange } = await import("./sourceRange");
  signal.throwIfAborted();
  const samples = await decodeSourceRange(file, startMs, endMs, signal);
  return { samples, durationMs: endMs - startMs, sha256 };
}

function mixDown(audio: AudioBuffer) {
  const samples = new Float32Array(audio.length);
  for (let index = 0; index < audio.numberOfChannels; index += 1) {
    const channel = audio.getChannelData(index);
    for (let sample = 0; sample < samples.length; sample += 1) {
      samples[sample] += channel[sample] / audio.numberOfChannels;
    }
  }
  return samples;
}

async function recognize(
  samples: Float32Array,
  language: BrowserTranscriptionLanguage,
  signal: AbortSignal,
  progress: (state: string) => void,
  trace: TraceContext,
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
        trace,
        settings?.session,
      );
      settings?.session?.remember(attempt, settings);
      return result;
    } catch (error) {
      signal.throwIfAborted();
      if (error === webgpuUnavailable) break;
      if (error instanceof Error && error.name === "AbortError") throw error;
      if (
        error instanceof BrowserTranscriptionError &&
        error.failure.stage === "inference" &&
        error.failure.code === "no_progress"
      )
        break;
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
    trace,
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
  private cancel?: () => void;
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
    if (this.cancel) throw new Error("文字起こしWorkerは別の区間を処理しています。");
    clearTimeout(this.timer);
    if (this.attempt !== attempt) this.dispose();
    this.attempt = attempt;
    return (this.worker ??= createWorker());
  }

  attach(cancel: () => void) {
    this.cancel = cancel;
  }

  release(reusable: boolean) {
    this.cancel = undefined;
    if (reusable) this.timer = setTimeout(() => this.dispose(), 30_000);
    else this.dispose();
  }

  dispose() {
    clearTimeout(this.timer);
    const cancel = this.cancel;
    this.cancel = undefined;
    this.worker?.terminate();
    this.worker = undefined;
    cancel?.();
  }
}

function runWorker(
  attempt: BrowserTranscriptionAttempt,
  samples: Float32Array,
  language: BrowserTranscriptionLanguage,
  signal: AbortSignal,
  progress: (state: string) => void,
  trace: TraceContext,
  session?: BrowserTranscriptionSession,
): Promise<WorkerTranscription> {
  signal.throwIfAborted();
  const startedAt = new Date().toISOString();
  const details = { ...trace, attempt, startedAt };
  traceBrowserTranscription("attempt_started", details);
  // 初期化や推論に失敗した Worker は使い回さない。
  let worker: Worker;
  try {
    worker = session?.acquire(attempt) ?? createWorker();
  } catch {
    const failure = { stage: "worker", code: "worker_error", attempt } as const;
    traceBrowserTranscription("failed", {
      ...details,
      phase: failure.stage,
      code: failure.code,
    });
    throw new BrowserTranscriptionError(
      "文字起こしWorkerを起動できませんでした。",
      failure,
    );
  }
  return new Promise((resolve, reject) => {
    let phase: BrowserInferencePhase = "worker";
    let settled = false;
    let watchdog: ReturnType<typeof setTimeout>;
    const abort = () =>
      finish(() => reject(new DOMException("Canceled", "AbortError")));
    const deadline = setTimeout(() => fail("deadline"), 300_000);
    const finish = (result: () => void, reusable = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      clearTimeout(watchdog);
      signal.removeEventListener("abort", abort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      if (session) session.release(reusable);
      else worker.terminate();
      result();
    };
    const fail = (code: BrowserRunFailure["code"], message?: string) => {
      const description =
        message ??
        `${phaseLabels[phase]}が進行しなかったため、文字起こしを中断しました。`;
      finish(() => {
        traceBrowserTranscription("failed", { ...details, phase, code });
        reject(
          new BrowserTranscriptionError(description, { stage: phase, code, attempt }),
        );
      });
    };
    const watchProgress = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(
        () => fail("no_progress"),
        phase === "model" ? 120_000 : 90_000,
      );
    };
    watchProgress();
    signal.addEventListener("abort", abort, { once: true });
    session?.attach(abort);
    worker.onerror = (event) => {
      event.preventDefault();
      fail("worker_error", "文字起こしWorkerが異常終了しました。");
    };
    worker.onmessageerror = () =>
      fail("message_error", "文字起こしWorkerからの応答を読み取れませんでした。");
    worker.onmessage = ({
      data,
    }: MessageEvent<
      Partial<WorkerTranscription> & {
        error?: string;
        code?: "invalid_output";
        progress?: BrowserInferenceProgress;
        webgpuUnavailable?: boolean;
      }
    >) => {
      if (!data || typeof data !== "object") {
        fail("message_error", "文字起こしWorkerからの応答を読み取れませんでした。");
        return;
      }
      if (data.progress) {
        if (phase !== data.progress.phase) {
          phase = data.progress.phase;
          traceBrowserTranscription("phase_started", { ...details, phase });
          progress(`${phaseLabels[phase]}を実行しています。`);
          watchProgress();
        } else if (data.progress.advanced) {
          watchProgress();
        }
        return;
      }
      if (data.webgpuUnavailable) {
        finish(() => {
          traceBrowserTranscription("adapter_unavailable", { ...details, phase });
          reject(webgpuUnavailable);
        });
        return;
      }
      if (data.error || typeof data.transcription !== "string" || !data.model) {
        const code =
          data.code ?? (phase === "model" ? "model_error" : "inference_error");
        fail(code, data.error || "端末の解析結果を読み取れませんでした。");
        return;
      }
      const { transcription, model } = data;
      finish(() => {
        traceBrowserTranscription("inference_finished", { ...details, phase });
        resolve({ transcription, model, segments: data.segments });
      }, true);
    };
    // WebGPU の失敗後にも同じ PCM を使えるよう、WASM の試行でのみ所有権を移す。
    try {
      worker.postMessage(
        { samples, language, attempt, reuse: Boolean(session) },
        attempt.startsWith("wasm") ? [samples.buffer] : [],
      );
    } catch {
      fail("message_error", "音声を文字起こしWorkerに送信できませんでした。");
    }
  });
}
