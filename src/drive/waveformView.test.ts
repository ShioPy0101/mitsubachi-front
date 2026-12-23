import { expect, it } from "vitest";
import { followView, moveView, revealView, zoomView } from "./waveformView";

const full = 600_000;
const view = { start: 100_000, end: 160_000 }; // 60 秒の表示範囲。30% は 118 秒。

it("keeps the view fixed until the playhead reaches 30%, then scrolls with it held at 30%", () => {
  expect(followView(view, full, 110_000, 109_984, 16)).toBe(view);
  expect(followView(view, full, 118_000, 117_984, 16)).toBe(view);
  // 30% を越えたら、進んだ分だけ連続的にずらす（再生位置は 30% のまま）。
  let current = followView(view, full, 118_016, 118_000, 16)!;
  expect(current.start).toBeCloseTo(100_016, 0);
  for (let ms = 118_032; ms <= 130_000; ms += 16)
    current = followView(current, full, ms, ms - 16, 16)!;
  expect(current.end - current.start).toBe(60_000);
  expect((130_000 - current.start) / 60_000).toBeCloseTo(0.3, 3);
});

it("clamps at the end of the audio and jumps only when the playhead leaves the view", () => {
  // 末尾に近づくと表示範囲は末尾で止まり、再生位置だけが右へ進む。
  let current: { start: number; end: number } = { start: 520_000, end: 580_000 };
  for (let ms = 538_000; ms <= 600_000; ms += 16)
    current = followView(current, full, ms, ms - 16, 16)!;
  expect(current).toEqual({ start: 540_000, end: 600_000 });
  // 表示範囲の外（シークで後ろ・前へ）は、すぐ左から 30% に置く。先頭では 0 で止める。
  expect(followView(view, full, 300_000, 299_984, 16)).toEqual({
    start: 282_000,
    end: 342_000,
  });
  expect(followView(view, full, 5_000, 4_984, 16)).toEqual({ start: 0, end: 60_000 });
});

it("moves a playhead seeked beyond 30% back to 30% gradually, without a jump", () => {
  // 再生中に 80% の位置へシーク：1 フレームでは少しだけ動き、続けると 30% に収まる。
  const after = followView(view, full, 148_000, 148_000, 16)!;
  expect(after.start - view.start).toBeGreaterThan(0);
  expect(after.start - view.start).toBeLessThan(2_000);
  let current = after;
  for (let frame = 1, ms = 148_000; frame < 300; frame += 1, ms += 16)
    current = followView(current, full, ms + 16, ms, 16)!;
  expect((148_000 + 300 * 16 - current.start) / 60_000).toBeCloseTo(0.3, 2);
});

it("keeps the playhead's relative position when zooming, and reveals a seek outside the view", () => {
  const anchor = 118_000; // 30%
  const zoomed = zoomView(view, full, 0.5, anchor)!;
  expect(zoomed.end - zoomed.start).toBe(30_000);
  expect((anchor - zoomed.start) / 30_000).toBeCloseTo(0.3, 6);
  expect(zoomView(view, full, 20, anchor)).toBeUndefined();
  expect(revealView(view, full, 150_000)).toBe(view);
  expect(revealView(view, full, 400_000)).toEqual({ start: 382_000, end: 442_000 });
  expect(moveView(view, full, -5_000)).toEqual({ start: 0, end: 60_000 });
  expect(moveView(undefined, full, 5_000)).toBeUndefined();
});
