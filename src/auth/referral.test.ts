import { describe, expect, it } from "vitest";

import { decodeRef } from "./referral";

const element = (index: number) => ({
  id: String(index).padStart(16, "0"),
  source: "lp_copy" as const,
  ts: 1798416000 + index,
});
// mitsubachi-lp の referral.test.ts と同じ値。片方だけ形式を変えると失敗する。
const REF =
  "eyJ2IjoxLCJpIjoiYWJjMTIzIiwiciI6W3siaWQiOiIwMDAwMDAwMDAwMDAwMDAwIiwic291cmNlIjoibHBfY29weSIsInRzIjoxNzk4NDE2MDAwfV0sIm0iOiJkaXNjb3JkIn0";

const encode = (value: unknown) =>
  btoa(typeof value === "string" ? value : JSON.stringify(value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const valid = { v: 1, i: "abc123", r: [element(0)], m: "discord" };

describe("ref の読み取り", () => {
  it("LP が作った値から、招待コードと経路を取り出す", () => {
    expect(decodeRef(REF)).toEqual({ code: "abc123", route: [element(0)] });
    const r = Array.from({ length: 20 }, (_, index) => element(index));
    expect(decodeRef(encode({ ...valid, i: "a".repeat(128), r }))?.route).toEqual(r);
  });

  it.each([
    ["空", ""],
    ["Base64URL ではない文字", `${REF}=`],
    ["長さの合わない Base64", "a"],
    ["UTF-8 ではない", "_w"],
    ["JSON ではない", encode("abc")],
    ["null", encode(null)],
    ["配列", encode([valid])],
    ["未知のバージョン", encode({ ...valid, v: 2 })],
    ["文字列のバージョン", encode({ ...valid, v: "1" })],
    ["未知の認証方式", encode({ ...valid, m: "email" })],
    ["空の招待コード", encode({ ...valid, i: "" })],
    ["文字列でない招待コード", encode({ ...valid, i: 1 })],
    ["長すぎる招待コード", encode({ ...valid, i: "a".repeat(129) })],
    ["余分な項目", encode({ ...valid, ua: "x" })],
    ["項目の不足", encode({ v: 1, i: "abc123", m: "discord" })],
    ["空の経路", encode({ ...valid, r: [] })],
    ["配列でない経路", encode({ ...valid, r: element(0) })],
    ["文字列の経路", encode({ ...valid, r: ["lp_copy"] })],
    [
      "深すぎる経路",
      encode({ ...valid, r: Array.from({ length: 21 }, (_, i) => element(i)) }),
    ],
    ["識別子の重複", encode({ ...valid, r: [element(0), element(0)] })],
    ["短い識別子", encode({ ...valid, r: [{ ...element(0), id: "a8K2pQ" }] })],
    ["未知の経路の種類", encode({ ...valid, r: [{ ...element(0), source: "x" }] })],
    ["整数でない時刻", encode({ ...valid, r: [{ ...element(0), ts: 1.5 }] })],
    ["範囲外の時刻", encode({ ...valid, r: [{ ...element(0), ts: 0 }] })],
    ["経路の余分な項目", encode({ ...valid, r: [{ ...element(0), ip: "x" }] })],
    ["長すぎる値", "a".repeat(4096)],
  ])("%sは受け付けない", (_label, ref) => {
    expect(decodeRef(ref)).toBeNull();
  });
});
