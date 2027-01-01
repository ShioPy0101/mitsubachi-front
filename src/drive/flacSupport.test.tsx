import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

// 実際のデコードは scripts/browser-audio で確かめ、ここではブラウザの応答ごとの扱いを確かめる。
function installDecoder(behavior: "decodes" | "rejects" | "silent" | "hangs") {
  vi.stubGlobal("EncodedAudioChunk", class {});
  vi.stubGlobal(
    "AudioDecoder",
    class {
      state = "configured";
      constructor(private init: AudioDecoderInit) {}
      configure() {}
      decode() {
        if (behavior === "decodes")
          this.init.output({ numberOfFrames: 1152, close() {} } as AudioData);
      }
      flush() {
        if (behavior === "rejects")
          return Promise.reject(new DOMException("decoding failed", "EncodingError"));
        return behavior === "hangs" ? new Promise(() => {}) : Promise.resolve();
      }
      close() {
        this.state = "closed";
      }
    },
  );
}

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  ["decodes", true],
  ["rejects", false],
  ["silent", false],
] as const)("judges a decoder that %s by its result", async (behavior, expected) => {
  installDecoder(behavior);
  const { canDecodeFlac } = await import("./flacSupport");
  expect(await canDecodeFlac()).toBe(expected);
});

it("gives up on a decoder that never answers", async () => {
  vi.useFakeTimers();
  installDecoder("hangs");
  const { canDecodeFlac } = await import("./flacSupport");
  const result = canDecodeFlac();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await result).toBe(false);
});

it("refuses FLAC with an explanation where AudioDecoder is missing", async () => {
  const { encodeUploadMp3 } = await import("./mp3Encoding");
  await expect(
    encodeUploadMp3(new File(["fLaC"], "録音.FLAC"), new AbortController().signal),
  ).rejects.toThrow(/このブラウザではFLACをMP3に変換できない/);
});

it("shows the notice only when conversion is forced and FLAC is unsupported", async () => {
  const { FlacSupportNotice } = await import("./FlacSupportNotice");
  const { canDecodeFlac } = await import("./flacSupport");
  const view = render(<FlacSupportNotice forced={false} />);
  await canDecodeFlac();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  view.rerender(<FlacSupportNotice forced />);
  expect(await screen.findByRole("status")).toHaveTextContent(
    "FLACはアップロードできません",
  );
});

it("shows no notice where FLAC can be decoded", async () => {
  installDecoder("decodes");
  const { FlacSupportNotice } = await import("./FlacSupportNotice");
  const { canDecodeFlac } = await import("./flacSupport");
  render(<FlacSupportNotice forced />);
  await canDecodeFlac();
  await Promise.resolve();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
