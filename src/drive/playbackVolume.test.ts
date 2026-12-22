import { describe, expect, it } from "vitest";
import { playbackGain, waveformPeak } from "./playbackVolume";

describe("playbackGain", () => {
  it.each([
    [0.1, Math.pow(10, -1 / 20) / 0.1], // 小さい音声は最大振幅が -1 dBFS になるまで上げる
    [1, Math.pow(10, -1 / 20)], // 最大振幅が 0 dBFS の音声は -1 dBFS まで下げる
    [1e-6, Math.pow(10, 30 / 20)], // 極端に小さい音声は +30 dB まで
    [0, 1], // 無音はそのまま
    [Number.NaN, 1],
  ])("最大振幅 %s の倍率は %s", (peak, want) => {
    expect(playbackGain(peak)).toBeCloseTo(want, 9);
  });
});

describe("waveformPeak", () => {
  it("全体を読んだ波形の最大値を返し、一部だけ読んだ概形では返さない", () => {
    const peaks = Float32Array.of(0.02, 0.25, 0.1);
    expect(waveformPeak({ durationMs: 30, bucketMs: 10, peaks })).toBe(
      Math.fround(0.25),
    );
    expect(
      waveformPeak({ durationMs: 30, bucketMs: 10, peaks, sampled: true }),
    ).toBeUndefined();
    expect(waveformPeak(undefined)).toBeUndefined();
  });
});
