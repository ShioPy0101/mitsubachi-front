import {
  BlobSource,
  Conversion,
  FLAC,
  Input,
  Mp3OutputFormat,
  Output,
  StreamTarget,
  WAVE,
  type StreamTargetChunk,
} from "mediabunny";

export function requiresMp3Encoding(file: File, enabled: boolean) {
  return enabled && /\.(wav|flac)$/i.test(file.name);
}

// PCM 全体を展開せず、MP3 の出力だけを Blob の断片として保持する。
// Xing ヘッダーは最終化時に先頭へ書き戻されるため、追記のみにはできない。
export async function encodeUploadMp3(
  file: File,
  signal: AbortSignal,
  onProgress?: (percent: number) => void,
): Promise<File> {
  signal.throwIfAborted();
  const { registerMp3Encoder } = await import("@mediabunny/mp3-encoder");
  registerMp3Encoder();
  signal.throwIfAborted();
  const input = new Input({ source: new BlobSource(file), formats: [WAVE, FLAC] });
  let parts: Blob[] = [];
  let size = 0;
  const target = new StreamTarget(
    new WritableStream<StreamTargetChunk>({
      write({ position, data }) {
        signal.throwIfAborted();
        if (position > size) throw new Error("MP3の出力位置が不正です。");
        const chunk = new Blob([data]);
        if (position === size) {
          parts.push(chunk);
        } else {
          const existing = new Blob(parts);
          parts = [
            existing.slice(0, position),
            chunk,
            existing.slice(position + data.byteLength),
          ];
        }
        size = Math.max(size, position + data.byteLength);
      },
    }),
    { chunked: true, chunkSize: 1024 * 1024 },
  );
  const output = new Output({ format: new Mp3OutputFormat(), target });
  let conversion: Conversion | undefined;
  const abort = () => {
    void conversion?.cancel().catch(() => undefined);
    input.dispose();
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error("音声トラックを読み取れませんでした。");
    const channels = await track.getNumberOfChannels();
    // MP3 が表現できないチャンネルを通知なしに失わない。
    if (channels < 1 || channels > 2)
      throw new Error("MP3変換はモノラル・ステレオ音声に対応しています。");
    signal.throwIfAborted();
    conversion = await Conversion.init({
      input,
      output,
      audio: { codec: "mp3", numberOfChannels: channels, bitrate: 192_000 },
    });
    signal.throwIfAborted();
    if (!conversion.isValid) throw new Error("この音声をMP3に変換できませんでした。");
    conversion.onProgress = (progress) => onProgress?.(Math.round(progress * 100));
    await conversion.execute();
    signal.throwIfAborted();
    if (!size) throw new Error("MP3変換結果が空です。");
    return new File(parts, file.name.replace(/\.(wav|flac)$/i, ".mp3"), {
      type: "audio/mpeg",
      lastModified: file.lastModified,
    });
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
    input.dispose();
    if (output.state !== "finalized" && output.state !== "canceled")
      await output.cancel().catch(() => undefined);
  }
}
