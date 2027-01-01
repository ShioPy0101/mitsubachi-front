import { expect, it } from "vitest";
import { joinSentences } from "./joinSentences";

it.each([
  [["We stop at Terminal.", "Thank you."], "We stop at Terminal. Thank you."],
  [["Bonjour à Orléans !", "Été."], "Bonjour à Orléans ! Été."],
  [["다음 역은 서울입니다.", "감사합니다."], "다음 역은 서울입니다. 감사합니다."],
  [["次は京橋です。", "乗り換えです。"], "次は京橋です。乗り換えです。"],
  [["次は京橋です。", "The next stop"], "次は京橋です。The next stop"],
  [["He said “go.”", "“Why?”"], "He said “go.” “Why?”"],
  [[], ""],
])("%j をつなぐ", (texts, expected) => {
  expect(joinSentences(texts)).toBe(expected);
});
