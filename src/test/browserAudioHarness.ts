// 実際のブラウザで、MP3 変換と端末での文字起こしに使う音声の読み取りを確かめる。
// scripts/browser-audio/run.mjs が本番と同じ条件でビルドして開く。アプリには含まれない。
import { transcribeInBrowser } from "../aiMaterials/browserTranscription";
import { canDecodeFlac, FlacUnsupportedError } from "../drive/flacSupport";
import { encodeUploadMp3 } from "../drive/mp3Encoding";

type Check = {
  name: string;
  // required は全ブラウザで成功が必要。measured はブラウザの対応しだいなので、結果を記録する。
  // measured でも、止まったまま返らない・壊れた音声を返す場合は失敗にする。
  kind: "required" | "measured";
  outcome: "passed" | "unsupported" | "failed";
  detail: string;
};
type Report = {
  userAgent: string;
  audioDecoder: boolean;
  flacDecoder: string;
  checks: Check[];
};

declare global {
  interface Window {
    browserAudioReport?: Report;
  }
}

const tone = 440;

function wave(sampleRate: number, channels: number, seconds: number, repeat = 1) {
  const samples = new Int16Array(sampleRate * channels * seconds);
  for (let i = 0; i < samples.length; i += 1)
    samples[i] =
      Math.sin((2 * Math.PI * tone * Math.floor(i / channels)) / sampleRate) * 16000;
  const bytes = samples.byteLength * repeat;
  const header = new DataView(new ArrayBuffer(44));
  const ascii = (offset: number, text: string) =>
    [...text].forEach((char, i) => header.setUint8(offset + i, char.charCodeAt(0)));
  ascii(0, "RIFF");
  header.setUint32(4, 36 + bytes, true);
  ascii(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, channels, true);
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * channels * 2, true);
  header.setUint16(32, channels * 2, true);
  header.setUint16(34, 16, true);
  ascii(36, "data");
  header.setUint32(40, bytes, true);
  return new File([header, ...Array<BlobPart>(repeat).fill(samples)], "音声.wav");
}

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new AssertionFailure(message);
}
class AssertionFailure extends Error {}

// 音の高さを零交差の数から求め、長さと合わせて中身が保たれていることを確かめる。
function inspect(samples: Float32Array, sampleRate: number, seconds: number) {
  const middle = samples.subarray(
    Math.floor(samples.length * 0.25),
    Math.floor(samples.length * 0.75),
  );
  let crossings = 0;
  for (let i = 1; i < middle.length; i += 1)
    if (middle[i - 1] < 0 && middle[i] >= 0) crossings += 1;
  const frequency = crossings / (middle.length / sampleRate);
  const duration = samples.length / sampleRate;
  assert(
    Math.abs(frequency - tone) < 5,
    `音の高さが ${frequency.toFixed(1)} Hz になった`,
  );
  assert(
    Math.abs(duration - seconds) < 0.2,
    `長さが ${duration.toFixed(2)} 秒になった`,
  );
  return `${frequency.toFixed(0)} Hz / ${duration.toFixed(2)} 秒`;
}

const signal = () => new AbortController().signal;

async function convert(
  file: File,
  seconds: number,
  channels = 2,
  encode = encodeUploadMp3,
) {
  const progress: number[] = [];
  const started = performance.now();
  const mp3 = await encode(file, signal(), (percent) => progress.push(percent));
  const elapsed = Math.round(performance.now() - started);
  assert(mp3.type === "audio/mpeg" && mp3.name.endsWith(".mp3"), "MP3 ではない");
  assert(progress.at(-1) === 100, "進捗が 100% にならない");
  // ブラウザ自身のデコーダーで読み直す。
  const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(
    await mp3.arrayBuffer(),
  );
  assert(audio.numberOfChannels === channels, `${audio.numberOfChannels} ch になった`);
  return `${inspect(audio.getChannelData(0), audio.sampleRate, seconds)}、変換 ${elapsed} ms`;
}

async function rejects(
  run: () => Promise<unknown>,
  matches: (error: Error) => boolean,
) {
  let value: unknown;
  try {
    value = await run();
  } catch (error) {
    assert(error instanceof Error || error instanceof DOMException, "例外ではない");
    assert(matches(error), `想定外のエラー: ${String(error)}`);
    return String(error);
  }
  throw new AssertionFailure(`拒否されなかった: ${String(value)}`);
}

// モデルの推論だけを置き換え、遅延読み込み・音声の読み取り・Worker への受け渡しは製品のコードを通す。
async function transcribe(range?: {
  file: Blob;
  sha256: string;
  startMs: number;
  endMs: number;
}) {
  const original = window.Worker;
  let received: Float32Array | undefined;
  window.Worker = class extends EventTarget {
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror = null;
    onmessageerror = null;
    terminate() {
      this.onmessage = null;
    }
    postMessage({ samples }: { samples: Float32Array }) {
      received = samples.slice();
      setTimeout(() =>
        this.onmessage?.(
          new MessageEvent("message", {
            data: { model: "check", transcription: "ok", segments: [] },
          }),
        ),
      );
    }
  };
  try {
    const result = await transcribeInBrowser(1, 2, "ja", signal(), undefined, {
      mode: "standard",
      range,
    });
    assert(result.transcription === "ok" && !!received, "Worker に音声が届かない");
    return { result, samples: received };
  } finally {
    window.Worker = original;
  }
}

async function main() {
  const fixture = async (name: string) =>
    new File([await (await fetch(`/fixtures/${name}`)).blob()], name);
  const checks: Check[] = [];
  const check = async (
    name: string,
    kind: Check["kind"],
    run: () => Promise<string>,
  ) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new AssertionFailure("時間内に終わらなかった")),
        120_000,
      );
    });
    try {
      checks.push({
        name,
        kind,
        outcome: "passed",
        detail: await Promise.race([run(), timeout]),
      });
    } catch (error) {
      const unsupported = kind === "measured" && !(error instanceof AssertionFailure);
      checks.push({
        name,
        kind,
        outcome: unsupported ? "unsupported" : "failed",
        detail: String(error),
      });
    } finally {
      clearTimeout(timer);
    }
  };

  await check("WAV 44.1kHz ステレオ → MP3", "required", () =>
    convert(wave(44100, 2, 2), 2),
  );
  await check("WAV 16kHz モノラル → MP3", "required", () =>
    convert(wave(16000, 1, 2), 2, 1),
  );
  await check("WAV 96kHz ステレオ → MP3", "required", () =>
    convert(wave(96000, 2, 2), 2),
  );
  await check("WAV 5分 → MP3", "required", () => convert(wave(48000, 2, 1, 300), 300));
  await check("6ch の WAV を拒否", "required", () =>
    rejects(
      () => encodeUploadMp3(wave(48000, 6, 1), signal()),
      (error) => error.message.includes("モノラル・ステレオ"),
    ),
  );
  await check("変換の中止", "required", () => {
    const abort = new AbortController();
    return rejects(
      () =>
        encodeUploadMp3(wave(48000, 2, 1, 600), abort.signal, (percent) => {
          if (percent >= 1) abort.abort();
        }),
      (error) => error.name === "AbortError",
    );
  });
  // 環境チェックに止められる前の、実際の変換の結果を計測する。
  const { encodeMp3 } = await import("../drive/mp3Encoder");
  const flacChecks: Check[] = [];
  for (const [name, file] of [
    ["FLAC 44.1kHz 16bit → MP3", "tone-44100-16bit.flac"],
    ["FLAC 96kHz 24bit → MP3", "tone-96000-24bit.flac"],
  ]) {
    await check(name, "measured", async () =>
      convert(await fixture(file), 2, 2, encodeMp3),
    );
    flacChecks.push(checks.at(-1)!);
  }
  await check("FLAC の環境チェックが実際の結果と一致", "required", async () => {
    const supported = await canDecodeFlac();
    for (const { name, outcome } of flacChecks)
      assert(
        (outcome === "passed") === supported,
        `判定は ${supported} だが、${name} は ${outcome}`,
      );
    return supported ? "利用できる" : "利用できない";
  });
  await check("FLAC を選んだときの動作", "required", async () => {
    const file = await fixture("tone-44100-16bit.flac");
    return (await canDecodeFlac())
      ? convert(file, 2)
      : rejects(
          () => encodeUploadMp3(file, signal()),
          (error) => error instanceof FlacUnsupportedError,
        );
  });

  const source = wave(44100, 2, 3);
  await check("文字起こし: 素材ファイルの読み取り", "required", async () => {
    const { result, samples } = await transcribe();
    assert(result.duration_ms === 2000, `長さが ${result.duration_ms} ms`);
    assert(/^[0-9a-f]{64}$/.test(result.source_sha256), "SHA-256 が無い");
    return inspect(samples, 16000, 2);
  });
  const range = (file: Blob) => async () => {
    const { samples } = await transcribe({
      file,
      sha256: "0".repeat(64),
      startMs: 500,
      endMs: 2500,
    });
    return inspect(samples, 16000, 2);
  };
  await check("文字起こし: WAV の区間の読み取り", "required", range(source));
  await check("文字起こし: MP3 の区間の読み取り", "measured", async () =>
    range(await encodeUploadMp3(source, signal()))(),
  );

  const hasDecoder = typeof AudioDecoder !== "undefined";
  let flacDecoder = "AudioDecoder なし";
  if (hasDecoder)
    try {
      // STREAMINFO を渡さないと判定できないブラウザがあるので、参考値として扱う。
      const { supported } = await AudioDecoder.isConfigSupported({
        codec: "flac",
        sampleRate: 44100,
        numberOfChannels: 2,
      });
      flacDecoder = `isConfigSupported=${supported}`;
    } catch (error) {
      flacDecoder = String(error);
    }
  window.browserAudioReport = {
    userAgent: navigator.userAgent,
    audioDecoder: hasDecoder,
    flacDecoder,
    checks,
  };
}

void main().catch((error: unknown) => {
  window.browserAudioReport = {
    userAgent: navigator.userAgent,
    audioDecoder: typeof AudioDecoder !== "undefined",
    flacDecoder: "",
    checks: [
      { name: "準備", kind: "required", outcome: "failed", detail: String(error) },
    ],
  };
});
