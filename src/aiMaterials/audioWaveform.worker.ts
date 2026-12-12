import { AudioSampleSink, FLAC, Input, MP3, UrlSource, WAVE } from "mediabunny";
import { readMonoSample, WaveformPeaks } from "./waveformPeaks";

self.onmessage = async ({ data: url }: MessageEvent<string>) => {
  const input = new Input({
    formats: [MP3, WAVE, FLAC],
    source: new UrlSource(url, {
      requestInit: { credentials: "include" },
      parallelism: 1,
      maxCacheSize: 4 * 1024 * 1024,
      getRetryDelay: () => null,
      handleUnhandledError: () => undefined,
    }),
  });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode()))
      throw new Error("Unsupported audio track");
    const peaks = new WaveformPeaks();
    let durationMs = 0;
    for await (const sample of new AudioSampleSink(track).samples(0)) {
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
