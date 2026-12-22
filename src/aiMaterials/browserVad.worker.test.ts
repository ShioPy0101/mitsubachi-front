// @vitest-environment node

import { afterEach, expect, it, vi } from "vitest";

const decoder = vi.hoisted(() => ({
  opened: [] as { close: ReturnType<typeof vi.fn> }[],
  finished: false,
}));

vi.mock("mediabunny", () => {
  // 0.1 秒ずつの 16 kHz モノラルの標本を 20 個返す。読む側が途中で抜けたら finished が立つ。
  async function* samples() {
    try {
      for (let index = 0; index < 20; index++) {
        const sample = {
          timestamp: index * 0.1,
          numberOfFrames: 1600,
          numberOfChannels: 1,
          sampleRate: 16_000,
          copyTo: (destination: Float32Array) => destination.fill(0.1),
          close: vi.fn(),
        };
        decoder.opened.push(sample);
        yield await Promise.resolve(sample);
      }
    } finally {
      decoder.finished = true;
    }
  }
  return {
    AudioSampleSink: class {
      samples = samples;
    },
    BlobSource: class {},
    Input: class {
      getPrimaryAudioTrack = () =>
        Promise.resolve({
          canDecode: () => Promise.resolve(true),
          getSampleRate: () => Promise.resolve(16_000),
        });
      dispose() {}
    },
    FLAC: {},
    MP3: {},
    WAVE: {},
  };
});

vi.mock("onnxruntime-web/wasm", () => ({
  env: { wasm: {} },
  Tensor: class {
    dispose() {}
  },
  InferenceSession: {
    create: () =>
      Promise.resolve({
        run: () => Promise.reject(new Error("推論に失敗")),
        release: () => Promise.resolve(),
      }),
  },
}));

afterEach(() => vi.unstubAllGlobals());

it.each([false, true])(
  "発話検出が途中で失敗しても、読んだ標本はすべて閉じる（音量の自動調整: %s）",
  async (normalizeVolume) => {
    vi.resetModules();
    decoder.opened = [];
    decoder.finished = false;
    const worker = {
      postMessage: vi.fn(),
      onmessage: null as null | ((event: MessageEvent) => Promise<void>),
    };
    vi.stubGlobal("self", worker);
    await import("./browserVad.worker");

    await worker.onmessage!(
      new MessageEvent("message", {
        data: {
          file: new Blob(),
          maxDurationMs: 60_000,
          maxSegments: 100,
          normalizeVolume,
        },
      }),
    );

    expect(worker.postMessage).toHaveBeenLastCalledWith({
      error: "発話区間を検出できませんでした。",
    });
    expect(decoder.finished).toBe(true);
    expect(decoder.opened.length).toBeGreaterThan(0);
    for (const sample of decoder.opened) expect(sample.close).toHaveBeenCalledTimes(1);
    // 音量を揃えるときは、測定で全体を読み終えてから検出で読み直す。
    if (normalizeVolume) expect(decoder.opened.length).toBeGreaterThan(20);
  },
);
