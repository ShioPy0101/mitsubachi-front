import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { AudioRunSettingsPanel } from "./AudioRunSettingsPanel";
import type { AudioOrganizingOptions } from "./audioJobs";
import { normalizeAudioRunSettings } from "./audioRunSettings";

function renderPanel(gemini = true, change = {}) {
  const options = {
    detection: "silence",
    transcription: "cloud",
    gemini,
  } as AudioOrganizingOptions;
  const settings = { ...normalizeAudioRunSettings(options, "available"), ...change };
  const onChange = vi.fn();
  render(
    <AudioRunSettingsPanel options={options} settings={settings} onChange={onChange} />,
  );
  return { settings, onChange };
}

const figureOf = (name: string) =>
  screen.getByText(name).closest("label")!.querySelector("svg")!;

it("図を押しても、保存形式とAI処理を選べる", () => {
  const { settings, onChange } = renderPanel();
  fireEvent.click(figureOf("個別の素材ファイルに分割する"));
  expect(onChange).toHaveBeenLastCalledWith({ ...settings, output: "split" });
  fireEvent.click(figureOf("内容に合わせて名前を変更する"));
  expect(onChange).toHaveBeenLastCalledWith({ ...settings, rename: false });
});

it("利用できないAI処理は、図を押しても変わらない", () => {
  const { onChange } = renderPanel(false);
  fireEvent.click(figureOf("内容に合わせて名前を変更する"));
  expect(onChange).not.toHaveBeenCalled();
});

const namesIn = (name: string) =>
  [...figureOf(name).querySelectorAll("text")].map((text) => text.textContent);

it("保存形式の図は、各形式を選んだ結果を、自動命名の設定に合わせたファイル名で示す", () => {
  renderPanel(true, { rename: false });
  expect(namesIn("元ファイルのまま保存する")).toEqual(["録音.wav", "録音.wav"]);
  expect(namesIn("個別の素材ファイルに分割する")).toEqual([
    "録音.wav",
    "001.wav",
    "002.wav",
    "003.wav",
  ]);
  cleanup();
  renderPanel(true, { rename: true });
  expect(namesIn("元ファイルのまま保存する")).toEqual(["録音.wav", "朝会の記録.wav"]);
  expect(namesIn("個別の素材ファイルに分割する")).toEqual([
    "録音.wav",
    "始まりの挨拶.wav",
    "予定の確認.wav",
    "道順の説明.wav",
  ]);
});

it("名前の変更の図は、選んでいなくても変更した結果を、保存形式に合わせて示す", () => {
  renderPanel(true, { rename: false, output: "rename" });
  expect(namesIn("内容に合わせて名前を変更する")).toEqual([
    "録音.wav",
    "朝会の記録.wav",
  ]);
  cleanup();
  renderPanel(true, { rename: false, output: "split" });
  expect(namesIn("内容に合わせて名前を変更する")).toEqual([
    "001.wav",
    "始まりの挨拶.wav",
  ]);
});

it("図の中の文字と説明文を、選択肢の名前に含めない", () => {
  renderPanel();
  expect(
    screen.getByRole("radio", { name: "元ファイルのまま保存する" }),
  ).toHaveAccessibleDescription("音声を分割せず、素材ごとの区間を記録します。");
  expect(
    screen.getByRole("checkbox", { name: "内容に合わせて名前を変更する" }),
  ).toBeChecked();
});
