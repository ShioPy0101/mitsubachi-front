import { decodeBrowserAudio } from "./browserAudio";

export type BrowserTranscriptionLanguage = "ja" | "en";
export type SpeechSegment = { start: number; end: number; text: string };

export type BrowserTranscription = {
  schema_version: 1;
  model: string;
  transcription: string;
  language: BrowserTranscriptionLanguage;
  transcription_segments?: SpeechSegment[];
  duration_ms: number;
  source_sha256: string;
};

export async function transcribeInBrowser(
  organizationId: number,
  driveItemId: number,
  language: BrowserTranscriptionLanguage,
  signal: AbortSignal,
  progress: (state: string) => void,
): Promise<BrowserTranscription> {
  progress("分割済み音声を読み込んでいます。");
  const { audio, checksum } = await decodeBrowserAudio(
    organizationId,
    { itemId: driveItemId },
    signal,
  );
  const samples = new Float32Array(audio.length);
  for (let index = 0; index < audio.numberOfChannels; index += 1) {
    const channel = audio.getChannelData(index);
    for (let sample = 0; sample < samples.length; sample += 1) {
      samples[sample] += channel[sample] / audio.numberOfChannels;
    }
  }
  signal.throwIfAborted();
  const worker = new Worker(
    new URL("./browserTranscription.worker.ts", import.meta.url),
    { type: "module" },
  );
  return new Promise((resolve, reject) => {
    const abort = () =>
      finish(() => reject(new DOMException("Canceled", "AbortError")));
    const timer = setTimeout(
      () =>
        finish(() =>
          reject(new Error("端末の文字起こしが時間内に完了しませんでした。")),
        ),
      300_000,
    );
    const finish = (result: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      worker.terminate();
      result();
    };
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () =>
      finish(() => reject(new Error("文字起こしWorkerを起動できませんでした。")));
    worker.onmessage = ({
      data,
    }: MessageEvent<{
      error?: string;
      progress?: string;
      model?: string;
      transcription?: string;
      segments?: SpeechSegment[];
    }>) => {
      if (data.progress) {
        progress(data.progress);
        return;
      }
      if (data.error || !data.model || data.transcription === undefined) {
        finish(() =>
          reject(new Error(data.error || "端末の解析結果を読み取れませんでした。")),
        );
        return;
      }
      const { transcription, model } = data;
      finish(() =>
        resolve({
          schema_version: 1,
          model,
          transcription,
          language,
          transcription_segments: data.segments,
          duration_ms: Math.round(audio.duration * 1000),
          source_sha256: Array.from(new Uint8Array(checksum), (byte) =>
            byte.toString(16).padStart(2, "0"),
          ).join(""),
        }),
      );
    };
    worker.postMessage({ samples, language }, [samples.buffer]);
  });
}
