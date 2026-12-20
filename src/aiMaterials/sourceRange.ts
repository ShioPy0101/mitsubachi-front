import { sha256 } from "@noble/hashes/sha2.js";
import { AudioSampleSink, BlobSource, FLAC, Input, MP3, WAVE } from "mediabunny";
import { browserSampleRate } from "./browserAudio";
import { VadFrames } from "./vadFrames";
import { readMonoSample } from "./waveformPeaks";

// 命名のみの実行では、区間は元ファイルの範囲を指す。元ファイルを端末に一度だけ保存し、
// 区間ごとにその範囲だけをデコードする（素材ファイルは作らない）。

// 元ファイル全体の SHA-256。サーバーは区間の結果を元ファイルの版と照合する。
export async function fileSha256(file: Blob, signal: AbortSignal) {
  const digest = sha256.create();
  const reader = file.stream().getReader();
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      digest.update(value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return Array.from(digest.digest(), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

// startMs から endMs までを 16 kHz モノラルにする。発話検出と同じ変換なので、時刻は検出結果と揃う。
export async function decodeSourceRange(
  file: Blob,
  startMs: number,
  endMs: number,
  signal: AbortSignal,
) {
  const length = Math.round(((endMs - startMs) * browserSampleRate) / 1000);
  if (startMs < 0 || length <= 0) throw new Error("区間の範囲が正しくありません。");
  const input = new Input({
    formats: [MP3, WAVE, FLAC],
    source: new BlobSource(file, { maxCacheSize: 4 * 1024 * 1024 }),
  });
  const abort = () => input.dispose();
  signal.addEventListener("abort", abort, { once: true });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode()))
      throw new Error("この端末ではこの音声形式をデコードできません。");
    const sampleRate = await track.getSampleRate();
    if (!Number.isSafeInteger(sampleRate) || sampleRate <= 0)
      throw new Error("音声のサンプリングレートを取得できませんでした。");
    const resampler = new VadFrames(sampleRate);
    const samples = new Float32Array(length);
    let written = 0;
    const write = (frame: Float32Array) => {
      const count = Math.min(frame.length, length - written);
      samples.set(frame.subarray(0, count), written);
      written += count;
    };
    let cursor = Math.round((startMs * sampleRate) / 1000);
    const last = Math.round((endMs * sampleRate) / 1000);
    for await (const sample of new AudioSampleSink(track).samples(
      startMs / 1000,
      endMs / 1000,
    )) {
      try {
        signal.throwIfAborted();
        if (sample.sampleRate !== sampleRate)
          throw new Error("途中でサンプリングレートが変わる音声には対応していません。");
        const start = Math.round(sample.timestamp * sampleRate);
        const end = start + sample.numberOfFrames;
        if (end <= cursor || cursor >= last || written >= length) continue;
        const mono = readMonoSample(sample, Math.max(0, cursor - start));
        for (const frame of resampler.push(mono, Math.max(0, start - cursor))) {
          write(frame);
        }
        cursor = end;
      } finally {
        sample.close();
      }
    }
    const rest = resampler.last();
    if (rest) write(rest);
    signal.throwIfAborted();
    if (!written) throw new Error("区間の音声を読み取れませんでした。");
    return samples.subarray(0, written);
  } finally {
    signal.removeEventListener("abort", abort);
    input.dispose();
  }
}
