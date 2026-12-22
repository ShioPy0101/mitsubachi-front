import { describe, expect, it } from "vitest";
import { RecognitionCompressor } from "./recognitionCompressor";

const levelOf = (value: number) => 20 * Math.log10(Math.abs(value));

// 一定の振幅（矩形波）を 1 秒流したあとの出力レベル（dBFS）。
function steady(level: number) {
  const amplitude = Math.pow(10, level / 20);
  const samples = Float32Array.from({ length: 16_000 }, (_, i) =>
    i % 2 ? -amplitude : amplitude,
  );
  new RecognitionCompressor(16_000).process(samples);
  return levelOf(samples[samples.length - 1]);
}

// サーバー（mitsubachi-go の compressor_test.go）と同じ入力・同じ期待値。
describe("RecognitionCompressor", () => {
  it.each([
    [-80, -68], // ニーより下：メイクアップゲインだけ
    [-50, -38],
    [-30, -18.94], // しきい値（ニーの中央）：0.94 dB 下げる
    [-10, -13], // しきい値より上：4:1
    [0, -10.5],
  ])("%s dBFS の音を %s dBFS にする", (level, want) => {
    expect(Math.abs(steady(level) - want)).toBeLessThan(0.01);
  });

  it("標本ごとにその場で掛け、遅らせない", () => {
    const samples = new Float32Array(100);
    samples[50] = -0.001;
    new RecognitionCompressor(16_000).process(samples);
    samples.forEach((value, index) => {
      if (index === 50) expect(value).toBeLessThan(0);
      else expect(value).toBe(0);
    });
  });

  it("5 ms のアタックで 63%、150 ms のリリースで 37% まで減衰量が動く", () => {
    const loud = Math.pow(10, -10 / 20);
    const compressor = new RecognitionCompressor(16_000);
    // -10 dBFS は定常で 15 dB 下げる。出力のレベルから減衰量を読む。
    const reduction = (input: number, output: number) =>
      levelOf(input) + 12 - levelOf(output);
    const attack = compressor.process(new Float32Array(80).fill(loud));
    expect(
      Math.abs(reduction(loud, attack[79]) - 15 * (1 - Math.exp(-1))),
    ).toBeLessThan(0.1);
    compressor.process(new Float32Array(16_000).fill(loud));
    const quiet = 1e-4;
    const release = compressor.process(new Float32Array(2_400).fill(quiet));
    expect(Math.abs(reduction(quiet, release[2_399]) - 15 * Math.exp(-1))).toBeLessThan(
      0.1,
    );
  });

  it("立ち上がりの大きな音は ±1 に収める", () => {
    const samples = Float32Array.of(0.9, -0.9);
    new RecognitionCompressor(16_000).process(samples);
    expect(Array.from(samples)).toEqual([1, -1]);
  });
});
