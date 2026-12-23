import { sha256 } from "@noble/hashes/sha2.js";
import {
  AudioSampleSink,
  BlobSource,
  FLAC,
  Input,
  InputAudioTrack,
  MP3,
  WAVE,
} from "mediabunny";
import * as ort from "onnxruntime-web/wasm";
import type { BrowserVadResult, VadRequest } from "./browserVad";
import { formatAudioDuration } from "./audioLimits";
import { applyGain, peakGain, peakOf, UpwardCompressor } from "./recognitionAudio";
import { SpeechRanges, VadFrames, VoicedFrames } from "./vadFrames";
import { readMonoSample, WaveformPeaks } from "./waveformPeaks";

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

class VadError extends Error {}

async function detect({ file, maxDurationMs, maxSegments }: VadRequest) {
  const tooMany = `検出した区間は1ファイルにつき${maxSegments}件まで登録できます。`;
  self.postMessage({ progress: "音声の形式を確認しています。" });
  const input = new Input({
    formats: [MP3, WAVE, FLAC],
    source: new BlobSource(file, { maxCacheSize: 4 * 1024 * 1024 }),
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) {
      throw new VadError("この端末ではこの音声形式をデコードできません。");
    }
    const ranges = new SpeechRanges();
    const voiced = new VoicedFrames();
    const peaks = new WaveformPeaks();
    const sampleRate = await track.getSampleRate();
    if (!Number.isSafeInteger(sampleRate) || sampleRate <= 0) {
      throw new VadError("音声のサンプリングレートを取得できませんでした。");
    }
    let lastProgress = performance.now();
    const advance = () => {
      const now = performance.now();
      if (now - lastProgress < 1000) return;
      lastProgress = now;
      self.postMessage({ advanced: true });
    };
    // 発話検出は認識用に前処理した 16 kHz の音声で行う（recognitionAudio.ts）。波形は元の音声のまま。
    // ピークノーマライゼーションには圧縮後の音声全体のピークが要るので、1 回目の読み込みで波形とピークを求め、
    // 2 回目の読み込みで同じ圧縮とピークの倍率を掛けて発話を検出する。どちらも少しずつ読み、音声全体は保持しない。
    self.postMessage({ progress: "音量を確認しています。" });
    const measuring = new UpwardCompressor(16000);
    let peak = 0;
    const cursor = await readFrames(
      track,
      sampleRate,
      maxDurationMs,
      (frame) => {
        peak = peakOf(measuring.process(frame), peak);
        advance();
      },
      (mono, startMs) => peaks.add(mono, startMs, sampleRate),
    );
    const gain = peakGain(peak);
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { wasm, mjs };
    self.postMessage({ progress: "発話検出モデルを読み込んでいます。" });
    const session = await ort.InferenceSession.create(modelURL, {
      executionProviders: ["wasm"],
    });
    let h: ort.Tensor = new ort.Tensor("float32", new Float32Array(128), [2, 1, 64]);
    let c: ort.Tensor = new ort.Tensor("float32", new Float32Array(128), [2, 1, 64]);
    const sr = new ort.Tensor("int64", BigInt64Array.of(16000n), [1]);
    self.postMessage({ progress: "発話を検出しています。" });
    const compressor = new UpwardCompressor(16000);
    async function classify(frame: Float32Array) {
      applyGain(compressor.process(frame), gain);
      const tensor = new ort.Tensor("float32", frame, [1, frame.length]);
      try {
        const { output, hn, cn } = await session.run({ input: tensor, h, c, sr });
        advance();
        const probability = Number(output.data[0]);
        ranges.push(probability);
        voiced.push(probability);
        output.dispose();
        h.dispose();
        c.dispose();
        h = hn;
        c = cn;
        if (ranges.ranges.length > maxSegments) throw new VadError(tooMany);
      } finally {
        tensor.dispose();
      }
    }
    try {
      await readFrames(track, sampleRate, maxDurationMs, classify);
    } finally {
      h.dispose();
      c.dispose();
      sr.dispose();
      // Worker は最後の応答後に終了する。ORT の解放完了を結果の送信条件にしない。
      void session.release().catch(() => undefined);
    }
    const duration = Math.round((cursor * 1000) / sampleRate);
    if (!duration) throw new VadError("発話検出に使える音声がありません。");
    ranges.finish(duration);
    if (ranges.ranges.length > maxSegments) throw new VadError(tooMany);
    const segments: [number, number][] = ranges.ranges.map(([start, end]) => [
      start,
      Math.min(duration, end),
    ]);
    self.postMessage({ progress: "音声の整合性を確認しています。" });
    const digest = sha256.create();
    await file.stream().pipeTo(
      new WritableStream({
        write(bytes) {
          digest.update(bytes);
          advance();
        },
      }),
    );
    const result: BrowserVadResult = {
      schema_version: 2,
      method: "browser",
      model: "silero-vad-legacy",
      duration_ms: duration,
      speech_ms: segments.reduce((total, [start, end]) => total + end - start, 0),
      segment_count: segments.length,
      segments,
      voiced_frames: voiced.base64(),
      source_sha256: Array.from(digest.digest(), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join(""),
    };
    return { result, waveform: peaks.finish(duration) };
  } finally {
    input.dispose();
  }
}

// 音声を先頭から読み、16 kHz のフレームにして順に渡す。読み終えた位置（標本数）を返す。
// onMono は元のサンプリングレートのモノラル音声とその開始時刻（ms）を受け取る（波形用）。
async function readFrames(
  track: InputAudioTrack,
  sampleRate: number,
  maxDurationMs: number,
  onFrame: (frame: Float32Array) => void | Promise<void>,
  onMono?: (mono: Float32Array, startMs: number) => void,
) {
  const resampler = new VadFrames(sampleRate);
  let cursor = 0;
  for await (const sample of new AudioSampleSink(track).samples(0)) {
    try {
      const start = Math.round(sample.timestamp * sampleRate);
      const end = start + sample.numberOfFrames;
      if (!Number.isSafeInteger(end))
        throw new VadError("音声の時刻を取得できませんでした。");
      if (end > (maxDurationMs / 1000) * sampleRate)
        throw new VadError(
          `端末での発話区間検出は${formatAudioDuration(maxDurationMs)}までです。`,
        );
      if (sample.sampleRate !== sampleRate)
        throw new VadError(
          "途中でサンプリングレートが変わる音声には対応していません。",
        );
      if (end <= cursor) continue;

      const frameOffset = Math.max(0, cursor - start);
      const mono = readMonoSample(sample, frameOffset);
      onMono?.(mono, (Math.max(cursor, start) * 1000) / sampleRate);
      for (const frame of resampler.push(mono, Math.max(0, start - cursor)))
        await onFrame(frame);
      cursor = end;
    } finally {
      sample.close();
    }
  }
  const finalFrame = resampler.last();
  if (finalFrame) await onFrame(finalFrame);
  return cursor;
}

self.onmessage = async ({ data }: MessageEvent<VadRequest>) => {
  try {
    self.postMessage(await detect(data));
  } catch (error) {
    self.postMessage({
      error:
        error instanceof VadError ? error.message : "発話区間を検出できませんでした。",
    });
  }
};
