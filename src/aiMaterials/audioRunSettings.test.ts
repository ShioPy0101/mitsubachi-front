import { expect, it } from "vitest";
import {
  audioRunDoesNothing,
  canPlaceByContent,
  folderModeFor,
  normalizeAudioRunSettings,
  audioRunSummary,
} from "./audioRunSettings";

const options = { transcription: "cloud", gemini: true } as Parameters<
  typeof normalizeAudioRunSettings
>[0];

it("既定は元ファイル保存と解析と改名、物理分割ではフォルダを作成する", () => {
  const settings = normalizeAudioRunSettings(options, "available");
  expect(settings).toMatchObject({
    scope: "full",
    output: "rename",
    rename: true,
    folderMode: "none",
    destination: "current",
  });
  expect(
    normalizeAudioRunSettings(options, "available", { ...settings, output: "split" }),
  ).toMatchObject({ folderMode: "ai" });
});

it.each([false, undefined])("保存済みの改名設定が%sなら改名しない", (rename) => {
  const initial = normalizeAudioRunSettings(options, "available");
  expect(
    normalizeAudioRunSettings(options, "available", { ...initial, rename }),
  ).toMatchObject({ scope: "full", rename: false });
});

it("AI命名を利用できない組織では、既定でも改名しない", () => {
  expect(
    normalizeAudioRunSettings({ ...options, gemini: false }, "available"),
  ).toMatchObject({ scope: "transcription", rename: false });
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
  expect(normalizeAudioRunSettings(options, "available", legacy)).toMatchObject({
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

it("内容に合う既存のフォルダへの保存は、保存形式によらず、内容を解析するときだけ指定する", () => {
  const settings = {
    ...normalizeAudioRunSettings(options, "available"),
    placeByContent: true,
  };
  expect(folderModeFor(settings)).toBe("existing");
  expect(folderModeFor({ ...settings, output: "split", rename: false })).toBe(
    "existing",
  );
  expect(folderModeFor({ ...settings, scope: "split" })).toBe("none");
  expect(audioRunDoesNothing(settings)).toBe(false);
  // 保存先は開始のたびに選ぶので、保存した設定からは戻らない。
  expect(normalizeAudioRunSettings(options, "available", settings)).not.toHaveProperty(
    "placeByContent",
  );
});

it("既存のフォルダへの振り分けは、組織の設定で使えると分かるときだけ選べる", () => {
  expect(canPlaceByContent(options)).toBe(false);
  expect(canPlaceByContent({ ...options, content_placement: true })).toBe(true);
  expect(
    canPlaceByContent({ ...options, content_placement: true, gemini: false }),
  ).toBe(false);
});

it("確認用の1行に、保存形式・解析・名前の変更をすべて示す", () => {
  const settings = normalizeAudioRunSettings(
    { detection: "silence", transcription: "cloud", gemini: true },
    "available",
  );
  expect(audioRunSummary(settings)).toBe(
    "元ファイルのまま保存・内容を解析・内容に合わせて名前を変更",
  );
  expect(
    audioRunSummary({ ...settings, output: "split", scope: "split", rename: false }),
  ).toBe("個別の素材ファイルに分割・内容の解析なし・名前の変更なし");
});
