import {
  ADTS,
  AudioSampleSink,
  FLAC,
  Input,
  MATROSKA,
  MP3,
  MP4,
  OGG,
  QTFF,
  UrlSource,
  WAVE,
  WEBM,
} from "mediabunny";
import { readMonoSample, WaveformPeaks } from "./waveformPeaks";

type WaveformRequest = {
  url: string;
  preview?: { durationMs: number; size: number | null | undefined };
};

self.onmessage = async ({ data: { url, preview } }: MessageEvent<WaveformRequest>) => {
  const useSparse =
    preview !== undefined &&
    (preview.durationMs > 600_000 ||
      preview.size == null ||
      preview.size > 64 * 1024 * 1024);
  const input = new Input({
    formats: [MP3, WAVE, FLAC, MP4, QTFF, WEBM, MATROSKA, OGG, ADTS],
    source: new UrlSource(url, {
      requestInit: { credentials: "include" },
      parallelism: 1,
      maxCacheSize: 4 * 1024 * 1024,
      getRetryDelay: () => null,
      handleUnhandledError: () => undefined,
      fetchFn: useSparse ? fetchSeekable : undefined,
    }),
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode()))
      throw new Error("Unsupported audio track");
    const sink = new AudioSampleSink(track);
    if (useSparse) {
      const durationMs = preview.durationMs;
      const peaks = new Uint8Array(360);
      const bucketMs = durationMs / peaks.length;
      const timestamps = Array.from(
        peaks,
        (_, index) => ((index + 0.5) * bucketMs) / 1000,
      );
      let index = 0;
      for await (const sample of sink.samplesAtTimestamps(timestamps)) {
        try {
          if (sample) {
            let peak = 0;
            for (const value of readMonoSample(sample))
              peak = Math.max(peak, Math.abs(value));
            peaks[index] = Math.round(Math.min(peak, 1) * 255);
          }
        } finally {
          sample?.close();
        }
        index++;
      }
      self.postMessage({ waveform: { durationMs, bucketMs, peaks } });
      return;
    }
    const peaks = new WaveformPeaks();
    let durationMs = 0;
    for await (const sample of sink.samples(0)) {
      try {
        const startMs = sample.timestamp * 1000;
        const endMs = startMs + (sample.numberOfFrames * 1000) / sample.sampleRate;
        if (!Number.isFinite(endMs) || sample.sampleRate <= 0)
          throw new Error("Invalid audio timestamp");
        peaks.add(readMonoSample(sample), startMs, sample.sampleRate);
        durationMs = Math.max(durationMs, endMs);
      } finally {
        sample.close();
      }
    }
    if (durationMs <= 0) throw new Error("Empty audio track");
    self.postMessage({ waveform: peaks.finish(durationMs) });
  } catch {
    self.postMessage({ error: true });
  } finally {
    input.dispose();
  }
};

async function fetchSeekable(...args: Parameters<typeof fetch>) {
  const response = await fetch(...args);
  // The large-file path relies on range reads to avoid a second full transfer.
  if (response.status !== 206) {
    await response.body?.cancel();
    throw new Error("Audio source does not support range requests");
  }
  return response;
}
