import { decodeBrowserAudio } from "./browserAudio";

export type BrowserVadResult = {
  schema_version: 1;
  method: "browser";
  model: "silero-vad-legacy";
  duration_ms: number;
  speech_ms: number;
  segment_count: number;
  segments: [number, number][];
  source_sha256: string;
};

export async function detectBrowserSpeech(
  organizationId: number,
  source: { file?: File; itemId?: number },
  signal: AbortSignal,
): Promise<BrowserVadResult> {
  const { audio, checksum } = await decodeBrowserAudio(organizationId, source, signal);
  const samples = new Float32Array(audio.length);
  const channels = Array.from({ length: audio.numberOfChannels }, (_, channel) =>
    audio.getChannelData(channel),
  );
  return runWorker(
    samples,
    channels,
    Math.round(audio.duration * 1000),
    checksum,
    signal,
  );
}

function runWorker(
  samples: Float32Array<ArrayBuffer>,
  channels: Float32Array[],
  duration: number,
  checksum: ArrayBuffer,
  signal: AbortSignal,
): Promise<BrowserVadResult> {
  signal.throwIfAborted();
  const worker = new Worker(new URL("./browserVad.worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise((resolve, reject) => {
    const cancel = () =>
      finish(() => reject(new DOMException("Speech detection canceled", "AbortError")));
    const timeout = setTimeout(
      () =>
        finish(() => reject(new Error("発話区間の検出が時間内に完了しませんでした。"))),
      120_000,
    );
    const finish = (complete: () => void) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      worker.terminate();
      complete();
    };
    signal.addEventListener("abort", cancel, { once: true });
    worker.onerror = () =>
      finish(() => reject(new Error("発話区間を検出できませんでした。")));
    worker.onmessage = (event: MessageEvent<{ segments?: [number, number][] }>) => {
      if (!event.data.segments) {
        finish(() => reject(new Error("発話区間を検出できませんでした。")));
        return;
      }
      const segments = event.data.segments;
      finish(() =>
        resolve({
          schema_version: 1,
          method: "browser",
          model: "silero-vad-legacy",
          duration_ms: duration,
          speech_ms: segments.reduce((total, [start, end]) => total + end - start, 0),
          segment_count: segments.length,
          segments,
          source_sha256: Array.from(new Uint8Array(checksum), (byte) =>
            byte.toString(16).padStart(2, "0"),
          ).join(""),
        }),
      );
    };
    // Web Audio owns the decoded buffers. Copy before transferring buffers to the worker.
    const pcm =
      channels.length === 1
        ? [channels[0].slice()]
        : channels.map((channel) => channel.slice());
    worker.postMessage({ samples, pcm, duration }, [
      samples.buffer,
      ...pcm.map(({ buffer }) => buffer),
    ]);
  });
}
