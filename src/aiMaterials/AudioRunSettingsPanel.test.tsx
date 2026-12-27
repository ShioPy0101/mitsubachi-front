import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { AudioRunSettingsPanel } from "./AudioRunSettingsPanel";
import type { AudioOrganizingOptions } from "./audioJobs";
import { normalizeAudioRunSettings } from "./audioRunSettings";

function renderPanel(gemini = true) {
  const options = {
    detection: "silence",
    transcription: "cloud",
    gemini,
  } as AudioOrganizingOptions;
  const settings = normalizeAudioRunSettings(options, "available");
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
  expect(onChange).toHaveBeenLastCalledWith({ ...settings, rename: true });
});

it("利用できないAI処理は、図を押しても変わらない", () => {
  const { onChange } = renderPanel(false);
  fireEvent.click(figureOf("内容に合わせて名前を変更する"));
  expect(onChange).not.toHaveBeenCalled();
});

it("図の中の文字を、選択肢の名前に含めない", () => {
  renderPanel();
  expect(
    screen.getByRole("checkbox", { name: "内容に合わせて名前を変更する" }),
  ).not.toBeChecked();
});
