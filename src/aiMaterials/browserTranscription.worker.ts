import { env, pipeline } from "@huggingface/transformers";

const modelId = "onnx-community/whisper-base";
const modelRevision = "1846881";

self.onmessage = async ({ data: samples }: MessageEvent<Float32Array>) => {
  try {
    env.allowLocalModels = false;
    const wasm = env.backends.onnx.wasm;
    if (wasm) wasm.numThreads = 1;
    const recognize = async (device: "webgpu" | "wasm") => {
      self.postMessage({ progress: "Whisperモデルを読み込んでいます。" });
      const recognizer = await pipeline("automatic-speech-recognition", modelId, {
        device,
        dtype: "q8",
        revision: modelRevision,
      });
      try {
        self.postMessage({ progress: "端末で文字起こしを実行しています。" });
        const output = await recognizer(samples, {
          task: "transcribe",
          chunk_length_s: 30,
          stride_length_s: 4,
        });
        if (Array.isArray(output)) throw new Error("Unexpected transcription");
        return output.text.trim();
      } finally {
        await recognizer.dispose();
      }
    };
    let transcription: string;
    if ("gpu" in navigator) {
      try {
        transcription = await recognize("webgpu");
      } catch {
        transcription = await recognize("wasm");
      }
    } else {
      transcription = await recognize("wasm");
    }
    self.postMessage({ transcription, model: modelId });
  } catch {
    self.postMessage({
      error:
        "端末で文字起こしできませんでした。モデルの通信状況と端末の空きメモリを確認してください。",
    });
  }
};
