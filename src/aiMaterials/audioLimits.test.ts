import { expect, it } from "vitest";
import {
  fallbackAudioLimits,
  formatAudioBytes,
  formatAudioDuration,
  limitsSchema,
} from "./audioLimits";

it("formats the limits that Ruby sends for guidance", () => {
  expect(formatAudioBytes(150 * 1024 * 1024)).toBe("150 MB");
  expect(formatAudioDuration(6 * 60 * 60 * 1000)).toBe("6時間");
  expect(formatAudioDuration(90 * 60 * 1000)).toBe("90分");
});

it("reads the limits of the preferences API and keeps the old values only as a fallback", () => {
  const limits = {
    max_source_bytes: 150 * 1024 * 1024,
    max_sources: 20,
    max_source_duration_ms: 6 * 60 * 60 * 1000,
    max_segments: 1000,
  };
  expect(limitsSchema.parse(limits)).toEqual(limits);
  expect(fallbackAudioLimits.max_source_bytes).toBe(100 * 1024 * 1024);
});
