import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { DevicePanel } from "./DevicePanel";
import { watchInstallPrompt } from "./install";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";

describe("DevicePanel", () => {
  it("iOS ではホーム画面への追加と、アプリでのログインを案内する", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE);
    render(<DevicePanel />);
    expect(screen.getByText(/「ホーム画面に追加」/)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("アプリとして開いているときと、追加できないブラウザでは出さない", () => {
    const { container, unmount } = render(<DevicePanel />);
    expect(container).toBeEmptyDOMElement();
    unmount();

    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(render(<DevicePanel />).container).toBeEmptyDOMElement();
  });

  it("対応するブラウザでは、ボタンを押したときだけインストールの確認を出す", async () => {
    watchInstallPrompt();
    render(<DevicePanel />);
    const prompt = vi.fn(() => Promise.resolve({ outcome: "accepted" }));
    const event = Object.assign(
      new Event("beforeinstallprompt", { cancelable: true }),
      {
        prompt,
      },
    );
    act(() => void window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(prompt).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "アプリをインストール" }));
    expect(prompt).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
