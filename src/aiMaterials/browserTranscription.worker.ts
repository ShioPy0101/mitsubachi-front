import { env, pipeline } from "@huggingface/transformers";
import {
  isInvalidBrowserTranscript,
  normalizeBrowserTranscript,
} from "./browserTranscriptQuality";
import type { BrowserTranscriptionLanguage } from "./browserTranscription";

const modelId = "onnx-community/whisper-base";
const modelRevision = "1846881";
const runtimeWasm = new URL(
  "../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm",
  import.meta.url,
).href;
const runtimeModule = new URL(
  "../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs",
  import.meta.url,
).href;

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
      wasm.wasmPaths = { wasm: runtimeWasm, mjs: runtimeModule };
    }
    self.postMessage({ progress: "Whisperモデルを読み込んでいます。" });
    // WebGPU の q8 デコーダーには例外を出さずに壊れた文字列を返す既知の不具合がある。
    const recognizer = await pipeline("automatic-speech-recognition", modelId, {
      device: "wasm",
      dtype: "q8",
      revision: modelRevision,
    });
    let transcription: string;
    try {
      self.postMessage({ progress: "端末で文字起こしを実行しています。" });
      const output = await recognizer(samples, {
        language,
        task: "transcribe",
        chunk_length_s: 30,
        stride_length_s: 4,
      });
      if (Array.isArray(output)) throw new Error("Unexpected transcription");
      transcription = normalizeBrowserTranscript(output.text);
    } finally {
      await recognizer.dispose();
    }
    if (isInvalidBrowserTranscript(transcription)) {
      self.postMessage({
        error:
          "端末の文字起こしで異常な繰り返しや文字化けを検出しました。もう一度実行してください。",
      });
      return;
    }
    self.postMessage({ transcription, model: modelId });
  } catch {
    self.postMessage({
      error:
        "端末で文字起こしできませんでした。モデルの通信状況と端末の空きメモリを確認してください。",
    });
  }
};
