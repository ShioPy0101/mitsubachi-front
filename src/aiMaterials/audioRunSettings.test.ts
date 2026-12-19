import { expect, it } from "vitest";
import {
  audioFeatureChoices,
  audioOutputChoices,
  audioRunSummary,
  normalizeAudioRunSettings,
  withAudioFeature,
  withAudioOutput,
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

it("機能チップは依存関係と組織の設定を守る", () => {
  const settings = normalizeAudioRunSettings(options, "available");
  expect(audioRunSummary(settings)).toEqual([
    "元ファイル維持",
    "文字起こし",
    "内容整理",
    "AI命名",
  ]);
  // 元ファイル維持では文字起こしを外せない。
  expect(audioFeatureChoices(options, settings).transcription).toMatchObject({
    selected: true,
    disabled: true,
  });
  const split = normalizeAudioRunSettings(
    options,
    "available",
    withAudioFeature(withAudioOutput(options, settings, "split"), "organizing", false),
  );
  expect(audioRunSummary(split)).toEqual(["素材分割", "文字起こし"]);
  const vadOnly = normalizeAudioRunSettings(
    options,
    "available",
    withAudioFeature(split, "transcription", false),
  );
  expect(audioRunSummary(vadOnly)).toEqual(["素材分割"]);
  // 元ファイル維持を選ぶと必要な文字起こしが自動で入る。
  const kept = normalizeAudioRunSettings(
    options,
    "available",
    withAudioOutput(options, vadOnly, "rename"),
  );
  expect(audioRunSummary(kept)).toEqual([
    "元ファイル維持",
    "文字起こし",
    "内容整理",
    "AI命名",
  ]);
  // 自動振り分けは内容整理を外すと現在のフォルダへ戻る。
  expect(
    withAudioFeature({ ...split, scope: "full", destination: "auto" }, "naming", false)
      .destination,
  ).toBe("current");

  const none = { ...options, transcription: "none", gemini: false } as typeof options;
  const noneSettings = normalizeAudioRunSettings(none, "available");
  expect(audioRunSummary(noneSettings)).toEqual(["素材分割"]);
  expect(audioOutputChoices(none, noneSettings).rename).toMatchObject({
    disabled: true,
    byPolicy: true,
  });
  const noGemini = audioFeatureChoices({ ...options, gemini: false }, settings);
  expect(noGemini.organizing).toMatchObject({ disabled: true, byPolicy: true });
  expect(noGemini.transcription.byPolicy).toBeUndefined();
});
