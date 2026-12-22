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

// サーバーと同じ線形合同法の一様雑音。
function hiss(meter: LoudnessMeter, amplitude: number, seconds: number) {
  const samples = new Float32Array(Math.round(seconds * loudnessSampleRate));
  let state = 1;
  for (let i = 0; i < samples.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    samples[i] =
      Math.round(amplitude * 32767 * (((state >>> 8) / (1 << 24)) * 2 - 1)) / 32768;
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

  it("音の間の背景を床として測り、デジタル無音は数えない", () => {
    const meter = new LoudnessMeter();
    for (let i = 0; i < 10; i++) {
      sine(meter, 997, 0.1, 1);
      hiss(meter, 0.001, 1); // -60 dBFS の一様雑音：RMS は -64.8 dBFS
      meter.write(new Float32Array(loudnessSampleRate / 2));
    }
    expect(Math.abs(meter.loudness().floorDbfs + 64.8)).toBeLessThan(0.5);
    const gaps = new LoudnessMeter();
    gaps.write(new Float32Array(5 * loudnessSampleRate));
    sine(gaps, 997, 0.1, 5);
    expect(Math.abs(gaps.loudness().floorDbfs + 23)).toBeLessThan(0.5);
  });

  it("数ミリ秒の打撃音では大きい標本の基準が上がらない", () => {
    const meter = new LoudnessMeter();
    for (let i = 0; i < 30; i++) {
      sine(meter, 997, 0.01, 1);
      hiss(meter, 0.0001, 1);
    }
    const clicks = new Float32Array(32).fill(32767 / 32768);
    meter.write(clicks);
    sine(meter, 997, 0.01, 1);
    meter.write(clicks);
    const got = meter.loudness();
    expect(Math.abs(got.peakDbfs + 40)).toBeLessThan(0.5);
    expect(normalizationGain(got)).toBe(20);
  });
});

const loud = (
  integratedLufs: number,
  peakDbfs: number,
  floorDbfs: number,
): Loudness => ({
  measured: true,
  integratedLufs,
  peakDbfs,
  floorDbfs,
});

// サーバー（mitsubachi-go の loudness_test.go）と同じ表。
describe("normalizationGain", () => {
  it.each<[string, Loudness, number]>([
    ["静かな録音を目標まで上げる", loud(-32.04, -12, -75), 11],
    ["上げるのは大きい標本が上限に届くまで", loud(-35, -6, -75), 5],
    ["上げる量には上限がある", loud(-60, -50, -90), 20],
    ["上げるのは背景が上限に届くまで", loud(-38, -14, -58), 8],
    ["雑音の多い背景は上げない", loud(-37.8, -14, -48.7), 0],
    ["大きな録音は大きい標本や背景によらず下げる", loud(-11.8, 2.4, -40), -8.2],
    ["下げる量には上限がある", loud(0, 0, 0), -20],
    ["上限を超える標本があっても静かな録音を下げない", loud(-34.9, 0, -75), 0],
    ["デジタル無音しか無い背景は上げ幅を抑えない", loud(-30, -10, -Infinity), 9],
    [
      "測れなければ利得は無い",
      { measured: false, integratedLufs: 0, peakDbfs: 0, floorDbfs: 0 },
      0,
    ],
  ])("%s", (_name, loudness, want) => {
    expect(normalizationGain(loudness)).toBe(want);
  });

  it("0.1 dB への丸めはサーバーと同じく半分を 0 から遠い方へ寄せる", () => {
    expect(normalizationGain(loud(-17.75, 0, -60))).toBe(-2.3);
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
