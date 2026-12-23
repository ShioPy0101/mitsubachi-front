import { describe, expect, it } from "vitest";
import {
  peakColumns,
  waveformDisplayGain,
  waveformDisplayMaximumGain,
  WaveformPeaks,
  type AudioWaveform,
} from "./waveformPeaks";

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

describe("waveformDisplayGain", () => {
  const waveform = (peaks: Float32Array, extra: Partial<AudioWaveform> = {}) => ({
    durationMs: peaks.length * 10,
    bucketMs: 10,
    peaks,
    ...extra,
  });

  it("raises a quiet recording to 90% of the height, ignoring the loudest 0.1% (short clicks)", () => {
    const peaks = new Float32Array(10_000).fill(0.05);
    peaks.fill(1, 0, 10); // 0.1% の突発音
    expect(waveformDisplayGain(waveform(peaks)) * 0.05).toBeCloseTo(0.9, 1);
    peaks.fill(1, 0, 11); // 0.1% を超えれば、その大きさにそろえる
    expect(waveformDisplayGain(waveform(peaks))).toBeCloseTo(0.9, 2);
  });

  it("leaves silence alone, caps the gain, and uses only the part read so far", () => {
    expect(waveformDisplayGain(waveform(new Float32Array(100)))).toBe(1);
    expect(waveformDisplayGain(waveform(new Float32Array(100).fill(0.002)))).toBe(
      waveformDisplayMaximumGain,
    );
    const partial = new Float32Array(100).fill(0.9);
    partial.fill(0.1, 0, 30);
    expect(
      waveformDisplayGain(waveform(partial, { durationMs: 300, partial: true })) * 0.1,
    ).toBeCloseTo(0.9, 1);
    expect(waveformDisplayGain(undefined)).toBe(1);
  });
});
