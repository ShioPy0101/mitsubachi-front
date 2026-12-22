import { expect, it } from "vitest";
import { WaveformPeaks } from "./waveformPeaks";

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
