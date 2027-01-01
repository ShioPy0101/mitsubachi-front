// @vitest-environment node
import { BlobSource, Input, MP3 } from "mediabunny";
import { describe, expect, it } from "vitest";
import { encodeUploadMp3, requiresMp3Encoding } from "./mp3Encoding";

function wave(channels = 2, seconds = 1) {
  const sampleRate = 44100;
  const pcmBytes = sampleRate * channels * seconds * 2;
  const bytes = new ArrayBuffer(44 + pcmBytes);
  const view = new DataView(bytes);
  const ascii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++)
      view.setUint8(offset + i, value.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, bytes.byteLength - 8, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, pcmBytes, true);
  return new File([bytes], "recording.WAV", { type: "audio/wav" });
}

describe("browser MP3 encoding", () => {
  it("only converts supported lossless files when enabled", () => {
    expect(requiresMp3Encoding(wave(), false)).toBe(false);
    expect(requiresMp3Encoding(wave(), true)).toBe(true);
    expect(requiresMp3Encoding(new File([], "recording.flac"), true)).toBe(false);
    expect(requiresMp3Encoding(new File([], "recording.mp3"), true)).toBe(false);
    expect(requiresMp3Encoding(new File([], "notes.txt"), true)).toBe(false);
  });
  it.each([1, 2])(
    "encodes %i channels to a readable MP3 with the same channel count",
    async (channels) => {
      const file = wave(channels);
      const progress: number[] = [];
      const mp3 = await encodeUploadMp3(file, new AbortController().signal, (p) =>
        progress.push(p),
      );
      expect(mp3.name).toBe("recording.mp3");
      expect(mp3.type).toBe("audio/mpeg");
      expect(mp3.size).toBeLessThan(file.size);
      expect(progress.at(-1)).toBe(100);
      expect(new Set(progress).size).toBe(progress.length);
      const input = new Input({ source: new BlobSource(mp3), formats: [MP3] });
      try {
        const track = await input.getPrimaryAudioTrack();
        expect(track).not.toBeNull();
        expect(await track?.getNumberOfChannels()).toBe(channels);
        expect(await track?.computeDuration()).toBeCloseTo(1, 0);
      } finally {
        input.dispose();
      }
    },
    20000,
  );
  it("rejects an already cancelled conversion", async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(encodeUploadMp3(wave(), abort.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
  it("explains rejected files in Japanese and keeps the original error as the cause", async () => {
    const encode = (file: File) => encodeUploadMp3(file, new AbortController().signal);
    const unreadable = "このWAVファイルはMP3に変換できませんでした。";
    const adpcm = new Uint8Array(await wave().arrayBuffer());
    adpcm[20] = 2;
    for (const file of [
      new File(["not audio"], "invalid.wav"),
      new File([adpcm], "adpcm.wav"),
    ]) {
      const error: unknown = await encode(file).catch((reason: unknown) => reason);
      expect(error).toMatchObject({ message: unreadable });
      expect((error as Error).cause).toBeInstanceOf(Error);
    }
    await expect(encode(wave(6))).rejects.toThrow(
      "3チャンネル以上のWAVはMP3に変換できません。",
    );
  });
});
