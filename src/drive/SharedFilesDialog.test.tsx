import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { clearSharedFiles, receiveSharedFiles } from "../pwa/sharedFiles";
import { SharedFilesDialog } from "./SharedFilesDialog";

const mp3 = new File(["a"], "録音.mp3");
const m4a = new File(["a"], "ボイスメモ.m4a");
const onUpload = vi.fn();
const onOrganize = vi.fn();

function share(files: unknown[]) {
  const container = new EventTarget() as EventTarget & Record<string, unknown>;
  container.startMessages = vi.fn();
  container.controller = { postMessage: vi.fn() };
  vi.stubGlobal("navigator", { ...navigator, serviceWorker: container });
  window.history.replaceState(null, "", "/?shared-files");
  receiveSharedFiles();
  act(
    () =>
      void container.dispatchEvent(
        new MessageEvent("message", { data: { sharedFiles: files } }),
      ),
  );
}

const renderDialog = (
  organizing?: React.ComponentProps<typeof SharedFilesDialog>["organizing"],
) =>
  render(
    <SharedFilesDialog
      destination="制作部 / ドライブ"
      organizing={organizing}
      onUpload={onUpload}
      onOrganize={onOrganize}
    />,
  );

beforeEach(() => {
  clearSharedFiles();
  onUpload.mockReset();
  onOrganize.mockReset();
  window.history.replaceState(null, "", "/");
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
});

it("共有を受けていなければ何も出さない", () => {
  expect(renderDialog().container).toBeEmptyDOMElement();
});

it("受け取っただけでは何も始めず、選んだ操作にだけファイルを渡す", async () => {
  renderDialog({ hint: "次の画面で確かめます。", maxSources: 3 });
  share([mp3]);
  expect(screen.getByText("録音.mp3")).toBeVisible();
  expect(screen.getByText("保存先：制作部 / ドライブ")).toBeVisible();
  expect(onUpload).not.toHaveBeenCalled();
  expect(onOrganize).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("button", { name: "AIで素材整理" }));
  expect(onOrganize).toHaveBeenCalledExactlyOnceWith([mp3]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("AIで使えない形式では理由を示し、アップロードはできる", async () => {
  renderDialog({ hint: "次の画面で確かめます。", maxSources: 3 });
  share([mp3, m4a]);
  expect(screen.getByRole("button", { name: "AIで素材整理" })).toBeDisabled();
  expect(screen.getByText(/MP3・WAV・FLACだけ/)).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "アップロード" }));
  expect(onUpload).toHaveBeenCalledExactlyOnceWith([mp3, m4a]);
});

it("AIを使えない組織ではアップロードだけを、受け取りに失敗したら再共有を案内する", async () => {
  renderDialog();
  share([mp3]);
  expect(screen.queryByRole("button", { name: "AIで素材整理" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "キャンセル" }));
  expect(onUpload).not.toHaveBeenCalled();

  share([]);
  expect(screen.getByText(/受け取れませんでした/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "アップロード" })).toBeNull();
});

it("次の画面で確かめられない組織では、設定を確かめるまでAIの処理を始めない", async () => {
  renderDialog({
    hint: "次に設定を確かめます。",
    maxSources: 3,
    confirm: { summary: "素材に分割", settings: <p>素材ごとに分割する</p> },
  });
  share([mp3]);
  expect(screen.queryByText("素材ごとに分割する")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "AIで素材整理" }));
  expect(screen.getByText("素材ごとに分割する")).toBeVisible();
  expect(screen.getByText("処理内容：素材に分割")).toBeVisible();
  expect(screen.getByText("保存先：制作部 / ドライブ")).toBeVisible();
  expect(screen.getByText("素材ごとに分割する").parentElement).toHaveFocus();
  expect(onOrganize).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("button", { name: "戻る" }));
  expect(screen.getByText("録音.mp3")).toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "AIで素材整理" }));
  await userEvent.click(screen.getByRole("button", { name: "アップロードして開始" }));
  expect(onOrganize).toHaveBeenCalledExactlyOnceWith([mp3]);
  expect(onUpload).not.toHaveBeenCalled();
});

it("何も処理しない設定では始められず、確認中に別の共有を受けたら選び直す", async () => {
  renderDialog({
    hint: "次に設定を確かめます。",
    maxSources: 3,
    confirm: {
      summary: "なし",
      settings: <p>設定</p>,
      blocked: "処理内容を選んでください。",
    },
  });
  share([mp3]);
  await userEvent.click(screen.getByRole("button", { name: "AIで素材整理" }));
  const start = screen.getByRole("button", { name: "アップロードして開始" });
  expect(start).toBeDisabled();
  expect(start).toHaveAccessibleDescription("処理内容を選んでください。");

  share([m4a]);
  expect(screen.queryByRole("button", { name: "アップロードして開始" })).toBeNull();
  expect(screen.getByText("ボイスメモ.m4a")).toBeVisible();
});
