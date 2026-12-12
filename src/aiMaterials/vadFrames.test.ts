import { expect, it } from "vitest";
import { SpeechRanges, VadFrames } from "./vadFrames";

it("retains the resampling phase across audio packets", () => {
  const resampler = new VadFrames(48000);
  const input = new Float32Array(4608).fill(0.25);
  expect([...resampler.push(input.subarray(0, 2000))]).toEqual([]);
  const frames = [...resampler.push(input.subarray(2000))];
  expect(frames).toHaveLength(1);
  expect(frames[0]).toEqual(new Float32Array(1536).fill(0.25));
  expect(resampler.last()).toBeNull();
});

it("keeps speech across input boundaries and omits brief transients", () => {
  const ranges = new SpeechRanges();
  for (const probability of [0.9, ...Array<number>(14).fill(0)])
    ranges.push(probability);
  for (const probability of [0.8, 0.6, 0.1, 0.9, 0.7]) ranges.push(probability);
  ranges.finish(1900);
  expect(ranges.ranges).toEqual([[1440, 1900]]);
});
