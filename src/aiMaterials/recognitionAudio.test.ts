import { describe, expect, it } from "vitest";
import {
  peakGain,
  prepareRecognitionAudio,
  recognitionPeakDb,
  UpwardCompressor,
} from "./recognitionAudio";

const levelOf = (value: number) => 20 * Math.log10(Math.abs(value));

// 一定の振幅（矩形波）を 1 秒流したあとの出力レベル（dBFS）。
function steady(level: number) {
  const amplitude = Math.pow(10, level / 20);
  const samples = Float64Array.from({ length: 16_000 }, (_, i) =>
    i % 2 ? -amplitude : amplitude,
  );
  const out = new UpwardCompressor(16_000).process(new Float32Array(samples));
  // Float32Array に入れた入力の丸め分を除くため、最後の入力と出力の比から読む。
  const last = new Float32Array([samples[samples.length - 1]])[0];
  return levelOf(last) + (levelOf(out[out.length - 1]) - levelOf(last));
}

// サーバー（mitsubachi-go の upward_test.go）と同じ入力・同じ期待値。
describe("UpwardCompressor", () => {
  it.each([
    [-100, -55], // フロアより下：ゲインは 45 dB で止まる
    [-80, -40],
    [-60, -30],
    [-20, -10],
    [0, 0], // フルスケールはそのまま
  ])("%s dBFS の音を %s dBFS にする", (level, want) => {
    expect(Math.abs(steady(level) - want)).toBeLessThan(1e-4);
  });

  it("立ち上がりは音そのもの以上に持ち上げず、無音が 150 ms 続くとゲインが戻る", () => {
    const onset = new Float32Array(180);
    onset.fill(0.1, 100);
    const step = new UpwardCompressor(16_000).process(onset);
    expect(step[179]).toBeCloseTo(
      0.31622776601683794 * (Math.fround(0.1) / 0.1) ** 0.5,
      6,
    );

    const samples = new Float32Array(18_400);
    samples.fill(0.1, 0, 16_000);
    samples[18_399] = 0.001;
    const release = new UpwardCompressor(16_000).process(samples);
    expect(release[18_399]).toBeCloseTo(0.005213684922861578, 6);
  });

  it("標本ごとにその場で掛け、遅らせない", () => {
    const out = new UpwardCompressor(16_000).process(
      Float32Array.of(0, 0, -0.001, 0, 0.5),
    );
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(0);
    expect(out[2]).toBeCloseTo(-0.03162277660168379, 6);
    expect(out[3]).toBe(0);
    expect(out[4]).toBeGreaterThanOrEqual(0.5);
  });
});

describe("peakGain", () => {
  it.each([
    [0, 1],
    [0.01, Math.pow(10, -1 / 20) / 0.01],
    [1, Math.pow(10, -1 / 20)], // 目標より大きいピークは目標まで下げる
    [1e-7, 1000], // 60 dB まで
  ])("ピーク %s の倍率は %s", (peak, want) => {
    expect(peakGain(peak)).toBeCloseTo(want, 9);
  });
});

describe("prepareRecognitionAudio", () => {
  it("録音レベルが違っても同じピークにそろえ、長さを変えない", () => {
    for (const amplitude of [0.001, 0.3]) {
      const samples = Float32Array.from(
        { length: 16_000 },
        (_, i) => amplitude * Math.sin((2 * Math.PI * 440 * i) / 16_000),
      );
      const out = prepareRecognitionAudio(samples, 16_000);
      expect(out.length).toBe(16_000);
      const peak = Math.max(...Array.from(out, Math.abs));
      expect(levelOf(peak)).toBeCloseTo(recognitionPeakDb, 4);
    }
  });
});
