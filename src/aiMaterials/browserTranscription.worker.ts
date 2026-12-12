import {
  env,
  pipeline,
  type ProgressCallback,
  type TextStreamer,
} from "@huggingface/transformers";
import {
  isInvalidBrowserTranscript,
  normalizeBrowserTranscript,
} from "./browserTranscriptQuality";
import type {
  BrowserInferencePhase,
  BrowserTranscriptionAttempt,
  BrowserTranscriptionLanguage,
  SpeechSegment,
} from "./browserTranscription";

const baseModel = "onnx-community/whisper-base";
const baseRevision = "1846881";
const tinyModel = "onnx-community/whisper-tiny";
const tinyRevision = "ff41770";
const models = {
  "webgpu-tiny": {
    model: tinyModel,
    revision: tinyRevision,
    device: "webgpu",
    dtype: "fp32",
  },
  "wasm-tiny": {
    model: tinyModel,
    revision: tinyRevision,
    device: "wasm",
    dtype: "q8",
  },
  // WebGPU の q8 デコーダーは例外を出さずに文字化けすることがある。
  "webgpu-turbo": {
    model: "onnx-community/whisper-large-v3-turbo",
    revision: "2f3ff544dec10f61ab7bcc7ba538766300ab5f91",
    device: "webgpu",
    dtype: "q4",
  },
  "webgpu-base": {
    model: baseModel,
    revision: baseRevision,
    device: "webgpu",
    dtype: "fp32",
  },
  wasm: { model: baseModel, revision: baseRevision, device: "wasm", dtype: "q8" },
} as const;

async function hasWebGpuAdapter(): Promise<boolean> {
  const gpu = (
    navigator as Navigator & {
      gpu?: { requestAdapter(): Promise<object | null> };
    }
  ).gpu;
  try {
    return Boolean(await gpu?.requestAdapter());
  } catch {
    return false;
  }
}

let recognizer: Awaited<ReturnType<typeof loadModel>> | undefined;

function loadModel(attempt: BrowserTranscriptionAttempt, progress: ProgressCallback) {
  const { model, ...options } = models[attempt];
  return pipeline("automatic-speech-recognition", model, {
    ...options,
    progress_callback: progress,
  });
}

self.onmessage = async ({
  data: { samples, language, attempt, reuse },
}: MessageEvent<{
  samples: Float32Array;
  language: BrowserTranscriptionLanguage;
  attempt: BrowserTranscriptionAttempt;
  reuse?: boolean;
}>) => {
  let phase: BrowserInferencePhase = "adapter";
  let lastActivity = -Infinity;
  const setPhase = (value: BrowserInferencePhase) => {
    phase = value;
    lastActivity = -Infinity;
    self.postMessage({ progress: { phase } });
  };
  const progressed = () => {
    const now = performance.now();
    if (now - lastActivity < 1000) return;
    lastActivity = now;
    self.postMessage({ progress: { phase, advanced: true } });
  };
  try {
    setPhase("adapter");
    if (attempt.startsWith("webgpu") && !recognizer && !(await hasWebGpuAdapter())) {
      self.postMessage({ webgpuUnavailable: true });
      return;
    }
    const { model } = models[attempt];
    env.allowLocalModels = false;
    const wasm = env.backends.onnx.wasm;
    if (wasm) {
      wasm.numThreads = 1;
      wasm.wasmPaths = {
        wasm: new URL(
          "../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm",
          import.meta.url,
        ).href,
        mjs: new URL(
          "../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs",
          import.meta.url,
        ).href,
      };
    }
    if (!recognizer) {
      setPhase("model");
      const bytesByFile = new Map<string, number>();
      recognizer = await loadModel(attempt, (event) => {
        if (
          event.status === "progress" &&
          event.loaded > (bytesByFile.get(event.file) ?? 0)
        ) {
          bytesByFile.set(event.file, event.loaded);
          progressed();
        } else if (event.status === "done" || event.status === "ready") {
          progressed();
        }
      });
    }
    const recognize = recognizer;
    let transcription: string;
    const segments: SpeechSegment[] = [];
    setPhase("inference");
    // generate は put と end だけを使う。途中の文字列を再デコードせず、トークン生成を監視する。
    const streamer = { put: progressed, end: progressed } as unknown as TextStreamer;
    const decode = async (retry: boolean) => {
      const result = await recognize(samples, {
        language,
        task: "transcribe",
        chunk_length_s: retry ? 15 : 30,
        stride_length_s: retry ? 2 : 4,
        return_timestamps: true,
        streamer,
        ...(retry ? { no_repeat_ngram_size: 6 } : {}),
      });
      if (Array.isArray(result)) throw new Error("Unexpected transcription");
      return result;
    };
    let output = await decode(false);
    transcription = normalizeBrowserTranscript(output.text);
    if (isInvalidBrowserTranscript(transcription)) {
      // デコーダーのループは同じ設定の再実行でも起き得るため、短い窓と生成制約で再試行する。
      progressed();
      output = await decode(true);
      transcription = normalizeBrowserTranscript(output.text);
      if (!transcription || isInvalidBrowserTranscript(transcription)) {
        self.postMessage({
          code: "invalid_output",
          error:
            "端末で有効な文字起こしを取得できませんでした。音声を確認し、設定を確認してください。",
        });
        return;
      }
    }
    const duration = samples.length / 16000;
    let bytes = 0;
    const encoder = new TextEncoder();
    for (const chunk of output.chunks ?? []) {
      const [start, end] = chunk.timestamp;
      const text = normalizeBrowserTranscript(chunk.text);
      if (!text || !Number.isFinite(start) || start < 0 || start >= duration) continue;
      const segment = { start, end: Math.min(end ?? duration, duration), text };
      if (!Number.isFinite(segment.end) || segment.end < start) continue;
      bytes += encoder.encode(JSON.stringify(segment)).length + 1;
      if (segments.length === 256 || bytes > 30 * 1024) break;
      segments.push(segment);
    }
    self.postMessage({
      transcription,
      model,
      segments: transcription ? segments : [],
    });
  } catch {
    self.postMessage({
      error:
        "端末で文字起こしできませんでした。モデルの通信状況と端末の空きメモリを確認してください。",
    });
  } finally {
    if (!reuse && recognizer) {
      const completed = recognizer;
      recognizer = undefined;
      try {
        await completed.dispose();
      } catch {
        // 呼び出し側は結果受信後に Worker 自体を終了する。
      }
    }
  }
};
