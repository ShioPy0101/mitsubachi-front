import { expect, it } from "vitest";
import { audioRunSummary, normalizeAudioRunSettings } from "./audioRunSettings";

const options = { transcription: "cloud", gemini: true } as Parameters<
  typeof normalizeAudioRunSettings
>[0];

it("既定は解析のみ", () => {
  const settings = normalizeAudioRunSettings(options, "available");
  expect(settings).toMatchObject({
    scope: "full",
    output: "rename",
    rename: false,
    folderMode: "none",
    destination: "current",
  });
  expect(audioRunSummary(settings)).toEqual(["素材解析"]);
});

it("解析なしでも保存形式とフォルダ設定を維持する", () => {
  const settings = normalizeAudioRunSettings(options, "available");
  for (const output of ["rename", "split"] as const) {
    expect(
      normalizeAudioRunSettings(options, "available", {
        ...settings,
        scope: "split",
        output,
        folderMode: "original",
      }),
    ).toMatchObject({
      scope: "split",
      output,
      folderMode: "original",
      rename: false,
      mode: null,
    });
  }
});

it("ファイル名とフォルダ名は独立する", () => {
  const settings = normalizeAudioRunSettings(options, "available");
  expect(
    normalizeAudioRunSettings(options, "available", { ...settings, folderMode: "ai" }),
  ).toMatchObject({ rename: false, folderMode: "ai" });
  expect(
    normalizeAudioRunSettings(options, "available", { ...settings, rename: true }),
  ).toMatchObject({ rename: true, folderMode: "none" });
});

it("組織ポリシーに従い命名を無効にする", () => {
  const settings = normalizeAudioRunSettings(options, "available");
  expect(
    normalizeAudioRunSettings({ ...options, gemini: false }, "available", {
      ...settings,
      rename: true,
      folderMode: "ai",
    }),
  ).toMatchObject({ scope: "transcription", rename: false, folderMode: "original" });
  expect(
    normalizeAudioRunSettings(
      { ...options, transcription: "none", gemini: false },
      "available",
    ),
  ).toMatchObject({ scope: "split", output: "rename" });
});

it("旧保存設定の分割と明示命名を引き継ぎ、既存フォルダ分類は解除する", () => {
  const settings = normalizeAudioRunSettings(options, "available");
  expect(
    normalizeAudioRunSettings(options, "available", {
      ...settings,
      output: undefined,
      rename: true,
      folderMode: undefined,
      destination: "auto",
    }),
  ).toMatchObject({
    output: "split",
    rename: true,
    folderMode: "none",
    destination: "current",
  });
});
