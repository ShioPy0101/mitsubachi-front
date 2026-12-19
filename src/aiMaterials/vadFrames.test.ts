import { expect, it } from "vitest";
import { SpeechRanges, VadFrames, VoicedFrames } from "./vadFrames";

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

it("keeps every frame that is not quiet from the same probabilities", () => {
  const voiced = new VoicedFrames();
  // Quiet, voiced at the speech and end thresholds, quiet, then a long run.
  for (const probability of [0.1, 0.3, 0.25, 0.2, ...Array<number>(9).fill(0.9)])
    voiced.push(probability);
  expect(voiced.count).toBe(13);
  // 0110 1111 | 1111 1000
  expect(Array.from(atob(voiced.base64()), (char) => char.charCodeAt(0))).toEqual([
    0b0110_1111, 0b1111_1000,
  ]);
});

it("grows to hold the frames of a long recording", () => {
  const voiced = new VoicedFrames();
  for (let frame = 0; frame < 20_000; frame += 1) voiced.push(frame % 2 ? 0.9 : 0);
  const bytes = atob(voiced.base64());
  expect(bytes).toHaveLength(2500);
  expect(bytes.charCodeAt(2499)).toBe(0b0101_0101);
});
