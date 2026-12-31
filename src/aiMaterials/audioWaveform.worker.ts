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
import { ChannelWaveformPeaks, type AudioWaveform } from "./waveformPeaks";

// 長い録音でも全体をデコードする（一部の時刻だけを読むと MP3 のシークで取得量が増え、途中で失敗していた）。
// 2^18 区間（1 MiB。ステレオ以上ではチャンネルごとにも同じ量）に収め、5 時間でも 1 区間 80 ms 程度。読んだところまでの波形を一定間隔で送る。
const capacity = 1 << 18;
const progressIntervalMs = 1000;

// チャンネルの分だけ大きくなるので、複製せずに渡す。
const send = (key: "progress" | "waveform", waveform: AudioWaveform) =>
  self.postMessage(
    { [key]: waveform },
    {
      transfer: [waveform.peaks, ...(waveform.channels ?? [])].map(
        ({ buffer }) => buffer as ArrayBuffer,
      ),
    },
  );

self.onmessage = async ({ data: { url } }: MessageEvent<{ url: string }>) => {
  const input = new Input({
    formats: [MP3, WAVE, FLAC, MP4, QTFF, WEBM, MATROSKA, OGG, ADTS],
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
    const sink = new AudioSampleSink(track);
    const peaks = new ChannelWaveformPeaks(capacity, track.numberOfChannels);
    let durationMs = 0;
    let reportedAt = performance.now();
    for await (const sample of sink.samples(0)) {
      try {
        const startMs = sample.timestamp * 1000;
        const endMs = startMs + (sample.numberOfFrames * 1000) / sample.sampleRate;
        if (!Number.isFinite(endMs) || sample.sampleRate <= 0)
          throw new Error("Invalid audio timestamp");
        peaks.add(sample, startMs);
        durationMs = Math.max(durationMs, endMs);
      } finally {
        sample.close();
      }
      if (performance.now() - reportedAt >= progressIntervalMs) {
        reportedAt = performance.now();
        send("progress", { ...peaks.finish(durationMs), partial: true });
      }
    }
    if (durationMs <= 0) throw new Error("Empty audio track");
    send("waveform", peaks.finish(durationMs));
  } catch {
    self.postMessage({ error: true });
  } finally {
    input.dispose();
  }
};
