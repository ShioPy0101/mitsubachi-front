import { z } from "zod";

export const limitsSchema = z.object({
  max_source_bytes: z.number().int().positive(),
  max_sources: z.number().int().positive(),
  max_source_duration_ms: z.number().int().positive(),
  max_segments: z.number().int().positive(),
});

export type AudioLimits = z.infer<typeof limitsSchema>;

// 上限の正は Ruby。limits を返さない古い API のときだけ、当時の値を使う。
export const fallbackAudioLimits: AudioLimits = {
  max_source_bytes: 100 * 1024 * 1024,
  max_sources: 20,
  max_source_duration_ms: 2 * 60 * 60 * 1000,
  max_segments: 100,
};

export function formatAudioBytes(bytes: number) {
  return `${Math.floor(bytes / (1024 * 1024))} MB`;
}

export function formatAudioDuration(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  return minutes % 60 === 0 ? `${minutes / 60}時間` : `${minutes}分`;
}
