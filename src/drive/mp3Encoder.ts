import { registerMp3Encoder } from "@mediabunny/mp3-encoder";
import {
  BlobSource,
  Conversion,
  Input,
  Mp3OutputFormat,
  Output,
  StreamTarget,
  WAVE,
  type StreamTargetChunk,
} from "mediabunny";

import { Mp3EncodingError, mp3EncodingFailedMessage } from "./mp3Encoding";

const unreadableMessage = "このWAVファイルはMP3に変換できませんでした。";

// PCM 全体を展開せず、MP3 の出力だけを Blob の断片として保持する。
// Xing ヘッダーは最終化時に先頭へ書き戻されるため、追記のみにはできない。
export async function encodeMp3(
  file: File,
  signal: AbortSignal,
  onProgress?: (percent: number) => void,
): Promise<File> {
  signal.throwIfAborted();
  registerMp3Encoder();
  const input = new Input({ source: new BlobSource(file), formats: [WAVE] });
  let parts: Blob[] = [];
  let size = 0;
  const target = new StreamTarget(
    new WritableStream<StreamTargetChunk>({
      write({ position, data }) {
        signal.throwIfAborted();
        if (position > size) throw new Error("unexpected MP3 write position");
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
  // 変換を始める前の失敗は、ファイルが壊れているか対応していない形式のため。
  let failureMessage = unreadableMessage;
  const abort = () => {
    void conversion?.cancel().catch(() => undefined);
    input.dispose();
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error("no audio track");
    const channels = await track.getNumberOfChannels();
    // MP3 が表現できないチャンネルを通知なしに失わない。
    if (channels > 2)
      throw new Mp3EncodingError("3チャンネル以上のWAVはMP3に変換できません。");
    signal.throwIfAborted();
    conversion = await Conversion.init({
      input,
      output,
      audio: { codec: "mp3", numberOfChannels: channels, bitrate: 192_000 },
    });
    signal.throwIfAborted();
    if (!conversion.isValid) throw new Error("no convertible track");
    // 音声のパケットごとに呼ばれるので、表示が変わるときだけ伝えて画面の再描画を抑える。
    let reported = -1;
    conversion.onProgress = (progress) => {
      const percent = Math.round(progress * 100);
      if (percent === reported) return;
      reported = percent;
      onProgress?.(percent);
    };
    failureMessage = mp3EncodingFailedMessage;
    await conversion.execute();
    signal.throwIfAborted();
    if (!size) throw new Error("empty MP3 output");
    return new File(parts, file.name.replace(/\.wav$/i, ".mp3"), {
      type: "audio/mpeg",
      lastModified: file.lastModified,
    });
  } catch (error) {
    signal.throwIfAborted();
    throw error instanceof Mp3EncodingError
      ? error
      : new Mp3EncodingError(failureMessage, { cause: error });
  } finally {
    signal.removeEventListener("abort", abort);
    input.dispose();
    if (output.state !== "finalized" && output.state !== "canceled")
      await output.cancel().catch(() => undefined);
  }
}
