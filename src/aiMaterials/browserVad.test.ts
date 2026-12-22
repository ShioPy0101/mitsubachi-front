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

it("音量を揃える録音であることを発話検出 Worker に伝える", async () => {
  const requests: unknown[] = [];
  vi.stubGlobal(
    "Worker",
    class {
      onmessage?: (event: MessageEvent) => void;
      postMessage = vi.fn((request: unknown) => {
        requests.push(request);
        queueMicrotask(() =>
          this.onmessage?.({ data: { error: "stop" } } as MessageEvent),
        );
      });
      terminate = vi.fn();
    },
  );
  for (const normalize of [true, false]) {
    await detectBrowserSpeech(
      1,
      { file: new File(["audio"], "source.wav") },
      new AbortController().signal,
      undefined,
      undefined,
      normalize,
    ).catch(() => undefined);
  }
  expect(requests).toMatchObject([
    { normalizeVolume: true },
    { normalizeVolume: false },
  ]);
});
