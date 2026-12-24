import type { AudioSample } from "mediabunny";

// peaks は区間ごとの振幅の最大値（0〜1 の線形値）。どの区間も実際の最大値なので、全体の最大は peaks の最大と一致する。
// partial は読み込み途中の波形（durationMs までしか読んでいないので、全体の最大値ではない）。
export type AudioWaveform = {
  durationMs: number;
  bucketMs: number;
  peaks: Float32Array;
  partial?: boolean;
};

export class WaveformPeaks {
  private bucketMs = 10;
  private readonly peaks: Float32Array;

  // capacity は区間の数の上限。超えると隣り合う区間をまとめるので、メモリは capacity×4 バイトで一定。
  constructor(capacity = 720) {
    this.peaks = new Float32Array(capacity);
  }

  add(samples: Float32Array, startMs: number, sampleRate: number) {
    const endMs = startMs + (samples.length * 1000) / sampleRate;
    this.fit(endMs);
    const framesPerBucket = (this.bucketMs * sampleRate) / 1000;
    const origin = (startMs * sampleRate) / 1000;
    let frame = Math.max(0, Math.ceil(-origin));
    while (frame < samples.length) {
      const index = Math.floor((origin + frame) / framesPerBucket);
      const stop = Math.min(
        samples.length,
        Math.ceil((index + 1) * framesPerBucket - origin),
      );
      let peak = 0;
      do {
        peak = Math.max(peak, Math.abs(samples[frame++]));
      } while (frame < stop);
      this.peaks[index] = Math.max(this.peaks[index], Math.min(peak, 1));
    }
  }

  finish(durationMs: number): AudioWaveform {
    this.fit(durationMs);
    return {
      durationMs,
      bucketMs: this.bucketMs,
      peaks: this.peaks.slice(0, Math.ceil(durationMs / this.bucketMs)),
    };
  }

  private fit(endMs: number) {
    // 長さが事前に分からなくても、隣接するピークをまとめてメモリ使用量を一定に保つ。
    while (endMs > this.bucketMs * this.peaks.length) {
      const half = this.peaks.length / 2;
      for (let index = 0; index < half; index++) {
        this.peaks[index] = Math.max(this.peaks[index * 2], this.peaks[index * 2 + 1]);
      }
      this.peaks.fill(0, half);
      this.bucketMs *= 2;
    }
  }
}

export function readMonoSample(sample: AudioSample, frameOffset = 0) {
  const frameCount = sample.numberOfFrames - frameOffset;
  const mono = new Float32Array(frameCount);
  const channel = new Float32Array(frameCount);
  for (let planeIndex = 0; planeIndex < sample.numberOfChannels; planeIndex++) {
    sample.copyTo(channel, {
      planeIndex,
      format: "f32-planar",
      frameOffset,
      frameCount,
    });
    for (let index = 0; index < frameCount; index++) {
      mono[index] += channel[index] / sample.numberOfChannels;
    }
  }
  return mono;
}

// 表示範囲 [startMs, endMs) を columns 本の縦線に分け、それぞれに含まれる区間の最大値を返す。
// 拡大して 1 本が区間より細くなると、その時刻を含む区間の値を使う。読んでいない範囲は 0。
export function peakColumns(
  waveform: AudioWaveform,
  startMs: number,
  endMs: number,
  columns: number,
) {
  const result = new Float32Array(columns);
  const { bucketMs, peaks } = waveform;
  const step = (endMs - startMs) / columns;
  for (let column = 0; column < columns; column++) {
    const from = startMs + column * step;
    let index = Math.max(0, Math.floor(from / bucketMs));
    const stop = Math.min(
      peaks.length,
      Math.max(index + 1, Math.ceil((from + step) / bucketMs)),
    );
    let peak = 0;
    for (; index < stop; index++) if (peaks[index] > peak) peak = peaks[index];
    result[column] = peak;
  }
  return result;
}
