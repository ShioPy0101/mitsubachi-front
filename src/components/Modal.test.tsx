import { render } from "@testing-library/react";
import { beforeEach, expect, it } from "vitest";

import { Modal } from "./Modal";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

it("重ねたモーダルを閉じても、下のモーダルを閉じるまで背景のスクロールを止める", () => {
  const modals = (lower: boolean, upper: boolean) => (
    <>
      <Modal open={lower} title="プレビュー" onClose={() => {}}>
        本文
      </Modal>
      <Modal open={upper} title="名前を変更" onClose={() => {}}>
        入力
      </Modal>
    </>
  );
  const { rerender } = render(modals(true, false));
  rerender(modals(true, true));
  rerender(modals(true, false));
  expect(document.body).toHaveClass("modal-open");
  rerender(modals(false, false));
  expect(document.body).not.toHaveClass("modal-open");
});
