import { sha256 } from "@noble/hashes/sha2.js";
import { AudioSampleSink, BlobSource, FLAC, Input, MP3, WAVE } from "mediabunny";
import * as ort from "onnxruntime-web/wasm";
import type { BrowserVadResult, VadRequest } from "./browserVad";
import { formatAudioDuration } from "./audioLimits";
import { applyGain, LoudnessMeter, normalizationGain } from "./loudness";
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

type Track = NonNullable<Awaited<ReturnType<Input["getPrimaryAudioTrack"]>>>;

// 音声を先頭から順にモノラルで読む。gap は前の標本との間の無音（標本数）、at は先頭の時刻（ms）。
async function* monoSamples(track: Track, sampleRate: number, maxDurationMs: number) {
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
      yield {
        mono: readMonoSample(sample, frameOffset),
        gap: Math.max(0, start - cursor),
        at: (Math.max(cursor, start) * 1000) / sampleRate,
      };
      cursor = end;
    } finally {
      sample.close();
    }
  }
  return cursor;
}

// 録音全体を発話検出と同じ 16 kHz モノラルで読み、音量を揃える利得を決める。
async function measureGain(
  track: Track,
  sampleRate: number,
  maxDurationMs: number,
  advance: () => void,
) {
  const meter = new LoudnessMeter();
  const resampler = new VadFrames(sampleRate);
  for await (const { mono, gap } of monoSamples(track, sampleRate, maxDurationMs)) {
    for (const frame of resampler.push(mono, gap)) meter.write(frame);
    advance();
  }
  const last = resampler.last();
  if (last) meter.write(last);
  return normalizationGain(meter.loudness());
}

async function detect({
  file,
  maxDurationMs,
  maxSegments,
  normalizeVolume,
}: VadRequest) {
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
    const resampler = new VadFrames(sampleRate);
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { wasm, mjs };
    self.postMessage({ progress: "発話検出モデルを読み込んでいます。" });
    const session = await ort.InferenceSession.create(modelURL, {
      executionProviders: ["wasm"],
    });
    let h: ort.Tensor = new ort.Tensor("float32", new Float32Array(128), [2, 1, 64]);
    let c: ort.Tensor = new ort.Tensor("float32", new Float32Array(128), [2, 1, 64]);
    const sr = new ort.Tensor("int64", BigInt64Array.of(16000n), [1]);
    let cursor = 0;
    let lastProgress = performance.now();
    const advance = () => {
      const now = performance.now();
      if (now - lastProgress < 1000) return;
      lastProgress = now;
      self.postMessage({ advanced: true });
    };
    // 音量を揃える録音は、検出の前に録音全体を一度読んで利得を決め、検出にはその利得を掛けた音声を使う。
    let gainDb: number | undefined;
    if (normalizeVolume) {
      self.postMessage({ progress: "音量を確認しています。" });
      gainDb = await measureGain(track, sampleRate, maxDurationMs, advance);
    }
    self.postMessage({ progress: "発話を検出しています。" });
    async function classify(frame: Float32Array) {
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
      const samples = monoSamples(track, sampleRate, maxDurationMs);
      for (;;) {
        const next = await samples.next();
        if (next.done) {
          cursor = next.value;
          break;
        }
        const { mono, gap, at } = next.value;
        // 波形は元ファイルのまま表示する。
        peaks.add(mono, at, sampleRate);
        if (gainDb) applyGain(mono, gainDb);
        for (const frame of resampler.push(mono, gap)) await classify(frame);
      }
      const finalFrame = resampler.last();
      if (finalFrame) await classify(finalFrame);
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
      ...(gainDb === undefined ? {} : { volume_gain_db: gainDb }),
    };
    return { result, waveform: peaks.finish(duration) };
  } finally {
    input.dispose();
  }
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
