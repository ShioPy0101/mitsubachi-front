import { expect, it } from "vitest";
import { normalizeAudioRunSettings, type AudioRunSettings } from "./audioRunSettings";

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
