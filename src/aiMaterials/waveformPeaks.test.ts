import { expect, it, vi } from "vitest";
import type { AudioSample } from "mediabunny";
import { ChannelWaveformPeaks, peakColumns, WaveformPeaks } from "./waveformPeaks";

it("keeps source offsets and silence while reducing PCM to bounded amplitude peaks", () => {
  const peaks = new WaveformPeaks();
  peaks.add(Float32Array.of(0, -0.5, 0.25), 20, 1000);
  expect(Array.from(peaks.finish(50).peaks)).toEqual([0, 0, 0.5, 0, 0]);
  peaks.add(Float32Array.of(0.75), 15_000, 1000);
  const waveform = peaks.finish(16_000);
  expect(waveform.durationMs).toBe(16_000);
  expect(waveform.bucketMs).toBe(40);
  expect(waveform.peaks.length).toBeLessThanOrEqual(720);
  expect(waveform.peaks[0]).toBe(0.5);
  expect(waveform.peaks[375]).toBe(0.75);
  expect(waveform.peaks[376]).toBe(0);
});

it("5時間でも上限の区間数に収め、表示範囲の縦線ごとに最大値を返す", () => {
  const capacity = 1 << 18;
  const peaks = new WaveformPeaks(capacity);
  const hour = 3_600_000;
  // 1 秒ごとに 1 サンプル（1 Hz）で 5 時間分。1 時間ごとに大きな音。
  for (let ms = 0; ms < 5 * hour; ms += 600_000) {
    const block = new Float32Array(600).fill(0.1);
    if (ms % hour === 0) block[0] = 0.9;
    peaks.add(block, ms, 1);
  }
  const waveform = peaks.finish(5 * hour);
  expect(waveform.peaks.length).toBeLessThanOrEqual(capacity);
  expect(waveform.bucketMs).toBeLessThanOrEqual(80);
  const full = peakColumns(waveform, 0, 5 * hour, 5);
  expect(Array.from(full)).toEqual([0.9, 0.9, 0.9, 0.9, 0.9].map(Math.fround));
  // 拡大した 1 時間目の 10 秒間は大きな音を含まない。
  expect(Array.from(peakColumns(waveform, hour + 10_000, hour + 20_000, 4))).toEqual(
    [0.1, 0.1, 0.1, 0.1].map(Math.fround),
  );
  // 区間より細い縦線は、その時刻を含む区間の値。読んでいない範囲は 0。
  const short = { durationMs: 20, bucketMs: 10, peaks: Float32Array.of(0.25, 0.5) };
  expect(Array.from(peakColumns(short, 0, 40, 8))).toEqual([
    0.25, 0.25, 0.5, 0.5, 0, 0, 0, 0,
  ]);
});

// 1 kHz。1 回の copyTo で 1 チャンネルだけを読む、mediabunny の AudioSample の代わり。
function sampleOf(channels: number[][]) {
  const copyTo = vi.fn((target: Float32Array, options: { planeIndex: number }) =>
    target.set(channels[options.planeIndex]),
  );
  const sample = {
    numberOfFrames: channels[0].length,
    numberOfChannels: channels.length,
    sampleRate: 1000,
    copyTo,
  };
  return { sample: sample as unknown as AudioSample, copyTo };
}

it("統合した波形を変えずに、実際の数のチャンネルの波形も同じ読み込みから集める", () => {
  const level = (value: number) => Array<number>(10).fill(value);
  const { sample, copyTo } = sampleOf([level(0.75), level(0), level(-0.25)]);
  const peaks = new ChannelWaveformPeaks(4, 3);
  peaks.add(sample, 0);
  peaks.add(sampleOf([level(0), level(0.5), level(0.25)]).sample, 10);
  // チャンネルごとに読み直さない。
  expect(copyTo).toHaveBeenCalledTimes(3);
  const short = peaks.finish(20);
  expect(Array.from(short.peaks)).toEqual([0.5 / 3, 0.25].map(Math.fround));
  expect(short.channels?.map((channel) => Array.from(channel))).toEqual([
    [0.75, 0],
    [0, 0.5],
    [0.25, 0.25],
  ]);
  // 容量を超えたら、統合した波形と同じ区切りにまとめる。
  peaks.add(sampleOf([level(0.125), level(0.125), level(0.125)]).sample, 70);
  const long = peaks.finish(80);
  expect(long.bucketMs).toBe(20);
  expect(long.channels?.map((channel) => Array.from(channel))).toEqual([
    [0.75, 0, 0, 0.125],
    [0.5, 0, 0, 0.125],
    [0.25, 0, 0, 0.125],
  ]);
  expect(long.channels?.every(({ length }) => length === long.peaks.length)).toBe(true);
});

it("モノラルでは、統合した波形と重複するチャンネルの波形を持たない", () => {
  const peaks = new ChannelWaveformPeaks(4, 1);
  peaks.add(sampleOf([Array<number>(10).fill(0.5)]).sample, 0);
  expect(peaks.finish(10)).toEqual({
    durationMs: 10,
    bucketMs: 10,
    peaks: Float32Array.of(0.5),
  });
});
