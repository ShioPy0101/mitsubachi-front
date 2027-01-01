// FLAC の読み取りはブラウザの AudioDecoder に頼る。機能が無いブラウザのほか、対応していると答えながら
// 実際のデコードに失敗するもの（Safari 27.2）や、対応していないと答えながら成功するものがあるため、
// isConfigSupported は使わず、短い FLAC を実際にデコードして確かめる。
// 判定が実際の変換と一致することは scripts/browser-audio で確かめている。

export const flacUnsupportedMessage =
  "このブラウザではFLACをMP3に変換できないため、FLACはアップロードできません。WAVかMP3を選ぶか、パソコン版のChromeまたはFirefoxをお使いください。";

export class FlacUnsupportedError extends Error {
  constructor() {
    super(flacUnsupportedMessage);
    this.name = "FlacUnsupportedError";
  }
}

// 44.1 kHz・16 bit・ステレオ、1 フレーム（1152 サンプル）の 440 Hz の音。先頭の 42 バイトが STREAMINFO まで。
const probe =
  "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";
const probeHeaderBytes = 42;
const probeTimeoutMs = 10_000;

let support: Promise<boolean> | undefined;

// 結果は環境で決まるので、ページを開いている間は使い回す。
export function canDecodeFlac() {
  return (support ??= decodeProbe());
}

async function decodeProbe() {
  if (typeof AudioDecoder === "undefined" || typeof EncodedAudioChunk === "undefined")
    return false;
  const bytes = Uint8Array.from(atob(probe), (char) => char.charCodeAt(0));
  let frames = 0;
  let decoder: AudioDecoder | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<boolean>((resolve, reject) => {
      timer = setTimeout(() => resolve(false), probeTimeoutMs);
      decoder = new AudioDecoder({
        output: (data) => {
          frames += data.numberOfFrames;
          data.close();
        },
        error: reject,
      });
      decoder.configure({
        codec: "flac",
        sampleRate: 44100,
        numberOfChannels: 2,
        description: bytes.slice(0, probeHeaderBytes),
      });
      decoder.decode(
        new EncodedAudioChunk({
          type: "key",
          timestamp: 0,
          data: bytes.slice(probeHeaderBytes),
        }),
      );
      decoder.flush().then(() => resolve(frames > 0), reject);
    });
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    if (decoder && decoder.state !== "closed") decoder.close();
  }
}
