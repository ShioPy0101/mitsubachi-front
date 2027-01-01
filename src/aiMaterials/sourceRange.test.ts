// @vitest-environment node

import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { fileSha256 } from "./fileSha256";
import { decodeSourceRange } from "./sourceRange";

// 1 秒ごとに振幅が 0.1, 0.2, 0.3 と変わる 48 kHz ステレオの WAV。
function steps() {
  const rate = 48_000;
  const frames = rate * 3;
  const data = new DataView(new ArrayBuffer(44 + frames * 4));
  const text = (offset: number, value: string) =>
    [...value].forEach((char, index) =>
      data.setUint8(offset + index, char.charCodeAt(0)),
    );
  text(0, "RIFF");
  data.setUint32(4, 36 + frames * 4, true);
  text(8, "WAVEfmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 2, true);
  data.setUint32(24, rate, true);
  data.setUint32(28, rate * 4, true);
  data.setUint16(32, 4, true);
  data.setUint16(34, 16, true);
  text(36, "data");
  data.setUint32(40, frames * 4, true);
  for (let frame = 0; frame < frames; frame++) {
    const value = Math.round(0.1 * (Math.floor(frame / rate) + 1) * 32767);
    data.setInt16(44 + frame * 4, value, true);
    data.setInt16(46 + frame * 4, value, true);
  }
  return new Blob([data.buffer], { type: "audio/wav" });
}

it("元ファイルの範囲だけを 16 kHz モノラルで読む", async () => {
  const samples = await decodeSourceRange(
    steps(),
    900,
    2_100,
    AbortSignal.timeout(10_000),
  );
  expect(samples.length).toBe(19_200);
  expect(samples[0]).toBeCloseTo(0.1, 2);
  expect(samples[2_000]).toBeCloseTo(0.2, 2);
  expect(samples[19_199]).toBeCloseTo(0.3, 2);
});

it("元ファイル全体の SHA-256 を返す", async () => {
  const file = steps();
  const expected = createHash("sha256")
    .update(new Uint8Array(await file.arrayBuffer()))
    .digest("hex");
  expect(await fileSha256(file, new AbortController().signal)).toBe(expected);
});
