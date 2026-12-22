import { describe, expect, it } from "vitest";
import {
  applyGain,
  LoudnessMeter,
  loudnessSampleRate,
  normalizationGain,
  type Loudness,
} from "./loudness";

function sine(
  meter: LoudnessMeter,
  frequency: number,
  amplitude: number,
  seconds: number,
) {
  const samples = new Float32Array(Math.round(seconds * loudnessSampleRate));
  for (let i = 0; i < samples.length; i++) {
    samples[i] =
      Math.round(
        amplitude *
          32767 *
          Math.sin((2 * Math.PI * frequency * i) / loudnessSampleRate),
      ) / 32768;
  }
  meter.write(samples);
}

// サーバー（mitsubachi-go の loudness_test.go）と同じ入力・同じ期待値。
describe("LoudnessMeter", () => {
  it.each([
    [1, -3.01, 0],
    [0.1, -23.01, -20],
    [0.01, -43.01, -40],
  ])("振幅 %s の 997 Hz の正弦波を BS.1770 のとおりに測る", (amplitude, lufs, peak) => {
    const meter = new LoudnessMeter();
    sine(meter, 997, amplitude, 10);
    const got = meter.loudness();
    expect(got.measured).toBe(true);
    expect(Math.abs(got.integratedLufs - lufs)).toBeLessThan(0.1);
    expect(Math.abs(got.peakDbfs - peak)).toBeLessThan(0.01);
  });

  it("無音と小さい間をゲートで除く", () => {
    const meter = new LoudnessMeter();
    sine(meter, 997, 0.1, 5);
    meter.write(new Float32Array(30 * loudnessSampleRate));
    sine(meter, 997, 0.0001, 5);
    sine(meter, 997, 0.1, 5);
    expect(Math.abs(meter.loudness().integratedLufs + 23.01)).toBeLessThan(0.2);
  });

  it("無音や短すぎる音声は測れず、利得は 0", () => {
    const silent = new LoudnessMeter();
    silent.write(new Float32Array(10 * loudnessSampleRate));
    expect(silent.loudness().measured).toBe(false);
    expect(normalizationGain(silent.loudness())).toBe(0);
    const short = new LoudnessMeter();
    sine(short, 997, 0.5, 0.3);
    expect(short.loudness().measured).toBe(false);
  });

  it("数ミリ秒の打撃音では大きい標本の基準が上がらない", () => {
    const meter = new LoudnessMeter();
    sine(meter, 997, 0.01, 60);
    const clicks = new Float32Array(32).fill(32767 / 32768);
    meter.write(clicks);
    sine(meter, 997, 0.01, 1);
    meter.write(clicks);
    const got = meter.loudness();
    expect(Math.abs(got.peakDbfs + 40)).toBeLessThan(0.5);
    expect(normalizationGain(got)).toBe(20);
  });
});

describe("normalizationGain", () => {
  it.each<[string, Loudness, number]>([
    [
      "静かな録音を目標まで上げる",
      { measured: true, integratedLufs: -32.04, peakDbfs: -12 },
      11,
    ],
    [
      "上げるのは大きい標本が上限に届くまで",
      { measured: true, integratedLufs: -35, peakDbfs: -6 },
      5,
    ],
    [
      "上げる量には上限がある",
      { measured: true, integratedLufs: -60, peakDbfs: -50 },
      20,
    ],
    [
      "大きな録音は大きい標本によらず下げる",
      { measured: true, integratedLufs: -11.8, peakDbfs: 2.4 },
      -8.2,
    ],
    ["下げる量には上限がある", { measured: true, integratedLufs: 0, peakDbfs: 0 }, -20],
    [
      "上限を超える標本があっても静かな録音を下げない",
      { measured: true, integratedLufs: -34.9, peakDbfs: 0 },
      0,
    ],
    ["測れなければ利得は無い", { measured: false, integratedLufs: 0, peakDbfs: 0 }, 0],
  ])("%s", (_name, loudness, want) => {
    expect(normalizationGain(loudness)).toBe(want);
  });

  it("0.1 dB への丸めはサーバーと同じく半分を 0 から遠い方へ寄せる", () => {
    expect(
      normalizationGain({ measured: true, integratedLufs: -17.75, peakDbfs: 0 }),
    ).toBe(-2.3);
  });
});

it("利得を浮動小数のまま掛け、0 なら変えない", () => {
  const samples = Float32Array.of(0.5, -0.25);
  applyGain(samples, 6.0206);
  expect(samples[0]).toBeCloseTo(1, 4);
  expect(samples[1]).toBeCloseTo(-0.5, 4);
  const same = Float32Array.of(0.3);
  applyGain(same, 0);
  expect(same[0]).toBeCloseTo(0.3, 6);
});
