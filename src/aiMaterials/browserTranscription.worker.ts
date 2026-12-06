import { env, pipeline } from "@huggingface/transformers";
import {
  isInvalidBrowserTranscript,
  normalizeBrowserTranscript,
} from "./browserTranscriptQuality";
import type {
  BrowserTranscriptionLanguage,
  SpeechSegment,
} from "./browserTranscription";

const modelId = "onnx-community/whisper-base";
const modelRevision = "1846881";

self.onmessage = async ({
  data: { samples, language },
}: MessageEvent<{
  samples: Float32Array;
  language: BrowserTranscriptionLanguage;
}>) => {
  try {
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
    self.postMessage({ progress: "Whisperモデルを読み込んでいます。" });
    // WebGPU の q8 デコーダーには例外を出さずに壊れた文字列を返す既知の不具合がある。
    const recognizer = await pipeline("automatic-speech-recognition", modelId, {
      device: "wasm",
      dtype: "q8",
      revision: modelRevision,
    });
    let transcription: string;
    const segments: SpeechSegment[] = [];
    try {
      self.postMessage({ progress: "端末で文字起こしを実行しています。" });
      const decode = async (retry: boolean) => {
        const result = await recognizer(samples, {
          language,
          task: "transcribe",
          chunk_length_s: retry ? 15 : 30,
          stride_length_s: retry ? 2 : 4,
          return_timestamps: true,
          ...(retry ? { no_repeat_ngram_size: 6 } : {}),
        });
        if (Array.isArray(result)) throw new Error("Unexpected transcription");
        return result;
      };
      let output = await decode(false);
      transcription = normalizeBrowserTranscript(output.text);
      if (isInvalidBrowserTranscript(transcription)) {
        // デコーダーのループは同じ設定の再実行でも起き得るため、短い窓と生成制約で再試行する。
        self.postMessage({
          progress: "異常な出力を検出したため、短い区間で再認識しています。",
        });
        output = await decode(true);
        transcription = normalizeBrowserTranscript(output.text);
        if (!transcription || isInvalidBrowserTranscript(transcription)) {
          self.postMessage({
            error:
              "端末で有効な文字起こしを取得できませんでした。音声を確認し、必要ならクラウド方式を選択してください。",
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
        if (!text || !Number.isFinite(start) || start < 0 || start >= duration)
          continue;
        const segment = { start, end: Math.min(end ?? duration, duration), text };
        if (!Number.isFinite(segment.end) || segment.end < start) continue;
        bytes += encoder.encode(JSON.stringify(segment)).length + 1;
        if (segments.length === 256 || bytes > 30 * 1024) break;
        segments.push(segment);
      }
    } finally {
      await recognizer.dispose();
    }
    self.postMessage({
      transcription,
      model: modelId,
      segments: transcription ? segments : [],
    });
  } catch {
    self.postMessage({
      error:
        "端末で文字起こしできませんでした。モデルの通信状況と端末の空きメモリを確認してください。",
    });
  }
};
