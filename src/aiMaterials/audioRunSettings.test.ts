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

it("命名のみは命名まで行う実行だけで選べ、生成先を使わない", () => {
  expect(normalizeAudioRunSettings(options, "available", saved)).toMatchObject({
    scope: "full",
    output: "rename",
    destination: "current",
  });
  const transcription = normalizeAudioRunSettings(options, "available", {
    ...saved,
    scope: "transcription",
  });
  expect(transcription.output).toBeUndefined();
  expect(
    normalizeAudioRunSettings({ ...options, gemini: false }, "available", saved).output,
  ).toBeUndefined();
});

it("分割・整理は保存済みの生成先を保つ", () => {
  const settings = normalizeAudioRunSettings(options, "available", {
    ...saved,
    output: "split",
  });
  expect(settings.output).toBeUndefined();
  expect(settings.destination).toBe("auto");
});
