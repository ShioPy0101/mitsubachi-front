import { NonRealTimeVAD } from "@ricky0123/vad-web";

const modelURL = new URL(
  "../../node_modules/@ricky0123/vad-web/dist/silero_vad_legacy.onnx",
  import.meta.url,
).href;
const wasm = new URL(
  "../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
  import.meta.url,
).href;
const mjs = new URL(
  "../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
  import.meta.url,
).href;

self.onmessage = async ({
  data,
}: MessageEvent<{
  samples: Float32Array;
  pcm: Float32Array[];
  duration: number;
}>) => {
  try {
    const { samples, pcm, duration } = data;
    for (const channel of pcm) {
      for (let i = 0; i < samples.length; i += 1) samples[i] += channel[i] / pcm.length;
    }
    const vad = await NonRealTimeVAD.new({
      modelURL,
      ortConfig(ort) {
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.wasmPaths = { wasm, mjs };
      },
    });
    const segments: [number, number][] = [];
    for await (const { start, end } of vad.run(samples, 16000)) {
      const last = segments.at(-1);
      const startMs = Math.max(last?.[1] ?? 0, Math.round(start));
      const endMs = Math.min(duration, Math.round(end));
      if (endMs > startMs) segments.push([startMs, endMs]);
      if (segments.length > 100) throw new Error("too many speech segments");
    }
    self.postMessage({ segments });
  } catch {
    self.postMessage({});
  }
};
