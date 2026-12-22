import { expect, it } from "vitest";
import { folderModeFor, normalizeAudioRunSettings } from "./audioRunSettings";

const options = { transcription: "cloud", gemini: true } as Parameters<
  typeof normalizeAudioRunSettings
>[0];

it("既定は元ファイル保存と解析、物理分割ではフォルダを作成する", () => {
  const settings = normalizeAudioRunSettings(options, "available");
  expect(settings).toMatchObject({
    scope: "full",
    output: "rename",
    rename: false,
    folderMode: "none",
    destination: "current",
  });
  expect(
    normalizeAudioRunSettings(options, "available", { ...settings, output: "split" }),
  ).toMatchObject({ folderMode: "original" });
});

it("元ファイル保存に戻すとフォルダを作らず、分割に戻すとフォルダを作る", () => {
  const initial = normalizeAudioRunSettings(options, "available");
  const split = normalizeAudioRunSettings(options, "available", {
    ...initial,
    output: "split",
    rename: true,
  });
  expect(split.folderMode).toBe("ai");
  const original = normalizeAudioRunSettings(options, "available", {
    ...split,
    output: "rename",
  });
  expect(original).toMatchObject({
    folderMode: "none",
    rename: true,
  });
  expect(folderModeFor({ ...split, output: "rename" })).toBe("none");
  expect(
    normalizeAudioRunSettings(options, "available", { ...original, output: "split" })
      .folderMode,
  ).toBe("ai");
});

it("解析なしの分割とフォルダ作成は可能で、AI命名は行わない", () => {
  const initial = normalizeAudioRunSettings(options, "available");
  expect(
    normalizeAudioRunSettings(options, "available", {
      ...initial,
      scope: "split",
      output: "split",
      rename: false,
    }),
  ).toMatchObject({
    scope: "split",
    folderMode: "original",
    rename: false,
    mode: null,
  });
});

it("命名が明示されていれば素材解析を自動で有効にする", () => {
  const initial = normalizeAudioRunSettings(options, "available");
  expect(
    normalizeAudioRunSettings(options, "available", {
      ...initial,
      scope: "split",
      mode: null,
      model: null,
      rename: true,
    }),
  ).toMatchObject({ scope: "full", rename: true, mode: "server" });
});

it("ポリシーに従い命名を無効にして元ファイル名のフォルダに戻す", () => {
  const settings = normalizeAudioRunSettings(options, "available");
  expect(
    normalizeAudioRunSettings({ ...options, gemini: false }, "available", {
      ...settings,
      output: "split",
      rename: true,
    }),
  ).toMatchObject({ scope: "transcription", rename: false, folderMode: "original" });
  expect(
    normalizeAudioRunSettings(
      { ...options, transcription: "none", gemini: false },
      "available",
    ),
  ).toMatchObject({ scope: "split", output: "rename", folderMode: "none" });
});

it("旧設定を安全に移行する", () => {
  const initial = normalizeAudioRunSettings(options, "available");
  const legacy = {
    ...initial,
    groupSplitFiles: false,
    output: undefined,
    folderMode: undefined,
    rename: true,
    destination: "auto" as const,
  };
  expect(
    normalizeAudioRunSettings(options, "available", legacy as typeof initial),
  ).toMatchObject({
    output: "split",
    rename: true,
    folderMode: "ai",
    destination: "current",
  });
  expect(
    normalizeAudioRunSettings(options, "available", {
      ...legacy,
      output: "split",
      folderMode: "none",
    }),
  ).toMatchObject({ folderMode: "ai" });
  expect(
    normalizeAudioRunSettings(options, "available", {
      ...legacy,
      output: "rename",
      folderMode: "ai",
    }),
  ).toMatchObject({ folderMode: "none", rename: true });
  expect(
    normalizeAudioRunSettings(options, "available", {
      ...legacy,
      output: "split",
      folderMode: "ai",
      rename: false,
    }),
  ).toMatchObject({ folderMode: "original", rename: false });
});

it("音量の自動調整は既定で有効、以前の保存値にも有効を補い、保存形式・AI処理と独立に保つ", () => {
  const initial = normalizeAudioRunSettings(options, "available");
  expect(initial.normalizeVolume).toBe(true);
  // 以前の保存値（項目が無い）。
  const legacy: Partial<typeof initial> = { ...initial };
  delete legacy.normalizeVolume;
  expect(
    normalizeAudioRunSettings(options, "available", legacy as typeof initial)
      .normalizeVolume,
  ).toBe(true);
  const off = { ...initial, normalizeVolume: false };
  for (const changed of [
    off,
    { ...off, output: "split" as const },
    { ...off, scope: "split" as const, mode: null, model: null },
  ]) {
    expect(
      normalizeAudioRunSettings(options, "available", changed).normalizeVolume,
    ).toBe(false);
  }
  // 素材解析を使えない組織でも指定できる。
  const noAnalysis = { transcription: "none", gemini: false } as typeof options;
  expect(normalizeAudioRunSettings(noAnalysis, "unavailable", off)).toMatchObject({
    scope: "split",
    normalizeVolume: false,
  });
});
