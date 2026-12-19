import { expect, it } from "vitest";
import {
  audioChecks,
  audioRunSummary,
  normalizeAudioRunSettings,
  withAudioCheck,
  type AudioCheck,
  type AudioRunSettings,
} from "./audioRunSettings";

const options = {
  transcription: "cloud",
  gemini: true,
} as Parameters<typeof normalizeAudioRunSettings>[0];

const saved: AudioRunSettings = {
  scope: "full",
  output: "rename",
  mode: "server",
  model: "auto",
  destination: "auto",
  folderId: 4,
  folderName: "整理先",
};

it("元ファイル維持は文字起こしのみでも選べ、生成先を使わない", () => {
  expect(normalizeAudioRunSettings(options, "available", saved)).toMatchObject({
    scope: "full",
    output: "rename",
    destination: "current",
  });
  const transcription = normalizeAudioRunSettings(options, "available", {
    ...saved,
    scope: "transcription",
  });
  expect(transcription.output).toBe("rename");
  expect(
    normalizeAudioRunSettings({ ...options, gemini: false }, "available", saved).output,
  ).toBe("rename");
});

it("分割・整理は保存済みの生成先を保つ", () => {
  const settings = normalizeAudioRunSettings(options, "available", {
    ...saved,
    output: "split",
  });
  expect(settings.output).toBeUndefined();
  expect(settings.destination).toBe("auto");
});

it("未保存設定は元ファイル維持、旧保存設定は物理分割のまま", () => {
  expect(normalizeAudioRunSettings(options, "available")).toMatchObject({
    scope: "full",
    output: "rename",
    destination: "current",
  });
  expect(
    normalizeAudioRunSettings({ ...options, gemini: false }, "available"),
  ).toMatchObject({ scope: "transcription", output: "rename" });
  expect(
    normalizeAudioRunSettings(options, "available", { ...saved, output: undefined })
      .output,
  ).toBeUndefined();
});

it("未保存設定は文字起こし・内容整理だけを行い、ファイルと名前を変えない", () => {
  const settings = normalizeAudioRunSettings(options, "available");
  expect(settings).toMatchObject({ scope: "full", output: "rename", rename: false });
  expect(audioRunSummary(settings)).toEqual(["文字起こし", "内容整理"]);
  const checks = audioChecks(options, settings);
  expect(
    (Object.keys(checks) as AudioCheck[]).map((check) => [
      check,
      checks[check].checked,
    ]),
  ).toEqual([
    ["transcription", true],
    ["organizing", true],
    ["split", false],
    ["rename", false],
  ]);
});

it("旧保存設定の全体補正は従来どおりファイル名を変える", () => {
  const legacy = normalizeAudioRunSettings(options, "available", {
    ...saved,
    output: undefined,
  });
  expect(legacy.rename).toBe(true);
  expect(audioRunSummary(legacy)).toEqual([
    "文字起こし",
    "内容整理",
    "素材分割",
    "AI命名",
  ]);
});

it("チェックの依存関係を守り、処理のない組み合わせを選べない", () => {
  const apply = (settings: AudioRunSettings, check: AudioCheck, checked: boolean) =>
    normalizeAudioRunSettings(
      options,
      "available",
      withAudioCheck(settings, check, checked),
    );
  let settings = normalizeAudioRunSettings(options, "available");
  // 素材を分割しなければ文字起こしは外せない。
  expect(audioChecks(options, settings).transcription).toMatchObject({
    checked: true,
    disabled: true,
  });
  settings = apply(settings, "rename", true);
  expect(audioRunSummary(settings)).toEqual(["文字起こし", "内容整理", "AI命名"]);
  // 内容整理を外すとファイル名の変更も外れ、入れ直しても戻らない。
  settings = apply(settings, "organizing", false);
  expect(audioChecks(options, settings).rename).toMatchObject({
    checked: false,
    disabled: true,
  });
  settings = apply(settings, "organizing", true);
  expect(settings.rename).toBe(false);
  settings = apply(settings, "split", true);
  settings = apply(settings, "transcription", false);
  expect(audioRunSummary(settings)).toEqual(["素材分割"]);
  const checks = audioChecks(options, settings);
  expect(checks.split).toMatchObject({ checked: true, disabled: true });
  expect(checks.organizing).toMatchObject({ checked: false, disabled: true });
  // 自動振り分けは内容整理を外すと現在のフォルダへ戻る。
  expect(
    withAudioCheck(
      { ...settings, scope: "full", destination: "auto" },
      "organizing",
      false,
    ).destination,
  ).toBe("current");
});

it("組織の設定で使えない処理は無効にし、理由を示す", () => {
  const none = { ...options, transcription: "none", gemini: false } as typeof options;
  const settings = normalizeAudioRunSettings(none, "available");
  expect(audioRunSummary(settings)).toEqual(["素材分割"]);
  const checks = audioChecks(none, settings);
  expect(checks.transcription).toMatchObject({ disabled: true, byPolicy: true });
  expect(checks.split).toMatchObject({ checked: true, disabled: true });
  const noGemini = { ...options, gemini: false };
  const transcription = normalizeAudioRunSettings(noGemini, "available");
  expect(audioRunSummary(transcription)).toEqual(["文字起こし"]);
  expect(audioChecks(noGemini, transcription).organizing).toMatchObject({
    disabled: true,
    byPolicy: true,
  });
  expect(audioChecks(noGemini, transcription).transcription.byPolicy).toBeUndefined();
});
