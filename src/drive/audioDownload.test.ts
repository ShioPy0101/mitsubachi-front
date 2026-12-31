import { describe, expect, it } from "vitest";
import { exportProcessing, type ChannelOutput, type ChannelUse } from "./audioDownload";
import { playbackPeakDb } from "./playbackVolume";

// 左だけに小さく入った収録。統合した波形は、左の半分の振幅になる。
const oneSided = {
  durationMs: 20,
  bucketMs: 10,
  peaks: Float32Array.of(0.125, 0.25),
  channels: [Float32Array.of(0.25, 0.5), Float32Array.of(0, 0.0625)],
};
const process = (output: ChannelOutput, use: ChannelUse, autoVolume = true) =>
  exportProcessing(oneSided, { autoVolume, output, use });
const gainFor = (peak: number) => playbackPeakDb - 20 * Math.log10(peak);

describe("exportProcessing", () => {
  it("元の構成のままで音量も変えなければ、何も指定しない", () => {
    expect(process("source", "both", false)).toEqual({});
  });

  it.each<[ChannelOutput, ChannelUse, number]>([
    ["source", "both", 0.5],
    ["stereo", "both", 0.5],
    ["mono", "both", 0.25],
    ["mono", "left", 0.5],
    ["stereo", "left", 0.5],
    ["mono", "right", 0.0625],
    ["stereo", "right", 0.0625],
  ])("%s・%s は、書き出すチャンネルの最大振幅から倍率を決める", (output, use, peak) => {
    const { gain_db } = process(output, use);
    expect(gain_db).toBeCloseTo(gainFor(peak), 1);
    // 書き出した音声は割れない。
    expect(peak * Math.pow(10, gain_db! / 20)).toBeLessThan(1);
  });

  it("音量を調整しなければ、チャンネルだけを指定する", () => {
    expect(process("stereo", "right", false)).toEqual({
      channel_output: "stereo",
      channel_use: "right",
    });
  });

  it("モノラルの音声では、どちらの側もその1つのチャンネルとして扱う", () => {
    const mono = { durationMs: 10, bucketMs: 10, peaks: Float32Array.of(0.5) };
    expect(
      exportProcessing(mono, { autoVolume: true, output: "stereo", use: "right" })
        .gain_db,
    ).toBeCloseTo(gainFor(0.5), 1);
  });

  it("3チャンネル以上をステレオにするときは、最も大きいチャンネルから倍率を決める", () => {
    // 書き出し側の合成は、元の最大振幅を超えない（mitsubachi-go の回帰テストで確かめる）。
    const surround = {
      durationMs: 10,
      bucketMs: 10,
      peaks: Float32Array.of(0.2),
      channels: [0.1, 0.1, 0.5, 0.1, 0.2, 0.2].map((peak) => Float32Array.of(peak)),
    };
    expect(
      exportProcessing(surround, { autoVolume: true, output: "stereo", use: "both" })
        .gain_db,
    ).toBeCloseTo(gainFor(0.5), 1);
  });

  it("読み終えていない波形と無音では、音量を変えない", () => {
    const settings = { autoVolume: true, output: "source", use: "both" } as const;
    expect(exportProcessing(undefined, settings)).toEqual({});
    expect(exportProcessing({ ...oneSided, partial: true }, settings)).toEqual({});
    expect(
      exportProcessing(
        { durationMs: 10, bucketMs: 10, peaks: Float32Array.of(0) },
        settings,
      ),
    ).toEqual({});
  });
});
