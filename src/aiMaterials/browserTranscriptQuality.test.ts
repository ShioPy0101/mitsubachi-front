import { expect, it } from "vitest";
import {
  isInvalidBrowserTranscript,
  normalizeBrowserTranscript,
} from "./browserTranscriptQuality";

it("detects a repeated decoder output even without replacement characters", () => {
  const phrase = "Washreu의 fest Bom safer par españ。";
  expect(isInvalidBrowserTranscript(`aust ${phrase.repeat(4)}`)).toBe(true);
  expect(isInvalidBrowserTranscript("ご利用ありがとうございます。".repeat(12))).toBe(
    true,
  );
});

it("rejects malformed text without classifying multilingual speech as malformed", () => {
  expect(isInvalidBrowserTranscript("wash � text � again")).toBe(true);
  expect(
    isInvalidBrowserTranscript("はい、はい、はい。次は東京です。Next stop is Tokyo."),
  ).toBe(false);
});

it("treats standalone sound labels as no speech while retaining spoken text", () => {
  expect(normalizeBrowserTranscript("（音楽） [Applause]")).toBe("");
  expect(normalizeBrowserTranscript("（音楽）次は東京です。")).toBe(
    "（音楽）次は東京です。",
  );
});
