// @vitest-environment node

import { afterEach, expect, it, vi } from "vitest";
import { detectBrowserSpeech } from "./browserVad";

afterEach(() => vi.unstubAllGlobals());

it("releases a VAD worker when startup produces no progress", async () => {
  vi.useFakeTimers();
  try {
    const terminate = vi.fn();
    vi.stubGlobal(
      "Worker",
      class {
        postMessage = vi.fn();
        terminate = terminate;
      },
    );
    const result = expect(
      detectBrowserSpeech(
        1,
        { file: new File(["audio"], "source.wav") },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ failure: { stage: "vad", code: "no_progress" } });
    await vi.advanceTimersByTimeAsync(90_000);
    await result;
    expect(terminate).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("rejects when origin storage never returns the source-audio directory", async () => {
  vi.useFakeTimers();
  try {
    vi.stubGlobal("navigator", {
      storage: { getDirectory: () => new Promise<never>(() => {}) },
    });
    const result = expect(
      detectBrowserSpeech(1, { itemId: 2 }, new AbortController().signal),
    ).rejects.toMatchObject({ failure: { stage: "vad", code: "no_progress" } });
    await vi.advanceTimersByTimeAsync(90_000);
    await result;
  } finally {
    vi.useRealTimers();
  }
});
