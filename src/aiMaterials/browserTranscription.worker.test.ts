// @vitest-environment node

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  BrowserTranscriptionSession,
  transcribeInBrowser,
} from "./browserTranscription";
import { RecognitionCompressor } from "./recognitionCompressor";

const pipeline = vi.hoisted(() =>
  vi.fn<
    (
      task: string,
      model: string,
      options: { device: string; dtype: string; revision: string },
    ) => Promise<unknown>
  >(),
);

vi.mock("./browserAudio", () => ({
  browserSampleRate: 16_000,
  decodeBrowserAudio: () =>
    Promise.resolve({
      audio: {
        length: 16_000,
        numberOfChannels: 1,
        duration: 1,
        getChannelData: () => new Float32Array(16_000).fill(0.25),
      },
      checksum: new Uint8Array(32).buffer,
    }),
}));

const decodeSourceRange = vi.hoisted(() =>
  vi.fn((_file: Blob, start: number, end: number) =>
    Promise.resolve(new Float32Array(((end - start) * 16_000) / 1000).fill(0.5)),
  ),
);
vi.mock("./sourceRange", () => ({ decodeSourceRange }));

vi.mock("@huggingface/transformers", () => ({
  env: { backends: { onnx: {} } },
  pipeline,
}));

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => {
  pipeline.mockReset();
});

it.each([true, false])(
  "retries corrupt text locally and only returns usable output (%s)",
  async (recoverable) => {
    vi.resetModules();
    const worker = {
      postMessage: vi.fn(),
      onmessage: null as null | ((event: MessageEvent) => Promise<void>),
    };
    vi.stubGlobal("self", worker);
    const corrupt = { text: "異常�な出力�" };
    const recovered = {
      text: "次は東京です。",
      chunks: [{ text: "次は東京です。", timestamp: [0, 1] }],
    };
    const recognize = Object.assign(
      vi
        .fn()
        .mockResolvedValueOnce(corrupt)
        .mockResolvedValueOnce(recoverable ? recovered : corrupt),
      { dispose: vi.fn() },
    );
    pipeline.mockResolvedValue(recognize);
    await import("./browserTranscription.worker");

    await worker.onmessage!(
      new MessageEvent("message", {
        data: { samples: new Float32Array(16_000), language: "ja", attempt: "wasm" },
      }),
    );

    expect(recognize).toHaveBeenCalledTimes(2);
    expect(recognize).toHaveBeenNthCalledWith(
      2,
      expect.any(Float32Array),
      expect.objectContaining({ chunk_length_s: 15, no_repeat_ngram_size: 6 }),
    );
    expect(worker.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining(
        recoverable
          ? {
              transcription: recovered.text,
              segments: [{ text: recovered.text, start: 0, end: 1 }],
            }
          : {
              error:
                "端末で有効な文字起こしを取得できませんでした。音声を確認し、設定を確認してください。",
            },
      ),
    );
    expect(recognize.dispose).toHaveBeenCalledOnce();
  },
);

const turbo = "onnx-community/whisper-large-v3-turbo";
const base = "onnx-community/whisper-base";
const text = "はい、はい、はい。次は東京です。Next stop is Tokyo.";
const output = { text, chunks: [{ text, timestamp: [0.1, 0.9] }] };

// Worker の通知と音声データの転送を再現し、呼び出し元から実際のハンドラーまで通す。
async function installWorker(requestAdapter?: () => Promise<object | null>) {
  vi.resetModules();
  const worker = {
    onmessage: null as null | ((event: MessageEvent) => Promise<void>),
    postMessage: vi.fn<(message: object) => void>(),
  };
  vi.stubGlobal("navigator", requestAdapter ? { gpu: { requestAdapter } } : {});
  vi.stubGlobal("self", worker);
  await import("./browserTranscription.worker");
  const terminated = vi.fn();
  vi.stubGlobal(
    "Worker",
    class {
      onmessage?: (event: MessageEvent) => void;
      terminate() {
        terminated();
        this.onmessage = undefined;
      }

      postMessage(data: { samples: Float32Array }, transfer: Transferable[]) {
        worker.postMessage.mockImplementation((message) => {
          this.onmessage?.(new MessageEvent("message", { data: message }));
        });
        void worker.onmessage!(
          new MessageEvent("message", { data: structuredClone(data, { transfer }) }),
        );
      }
    },
  );
  return terminated;
}

it.each([
  ["WebGPU API absent", undefined],
  ["no adapter", () => Promise.resolve(null)],
  ["adapter request fails", () => Promise.reject(new Error("adapter unavailable"))],
] as const)("uses WASM when %s", async (_case, requestAdapter) => {
  await installWorker(requestAdapter);
  pipeline.mockResolvedValue(
    Object.assign(vi.fn().mockResolvedValue(output), { dispose: vi.fn() }),
  );

  const result = await transcribeInBrowser(
    1,
    2,
    "ja",
    new AbortController().signal,
    vi.fn(),
  );

  expect(pipeline).toHaveBeenCalledExactlyOnceWith(
    "automatic-speech-recognition",
    base,
    expect.objectContaining({
      device: "wasm",
      dtype: "q8",
      revision: "1846881",
    }),
  );
  expect(result).toMatchObject({
    model: base,
    transcription: text,
    transcription_segments: [{ text, start: 0.1, end: 0.9 }],
  });
});

it.each([
  ["Turbo succeeds", null, null, turbo, ["q4"]],
  ["Turbo initialization fails", "init", null, base, ["q4", "fp32"]],
  ["Turbo inference fails", "run", null, base, ["q4", "fp32"]],
  [
    "both WebGPU variants return corrupt output",
    "corrupt",
    "corrupt",
    base,
    ["q4", "fp32", "q8"],
  ],
] as const)("%s", async (_case, turboFailure, baseFailure, model, dtypes) => {
  const terminated = await installWorker(() => Promise.resolve({}));
  const failures = [turboFailure, baseFailure, null];
  const disposals: ReturnType<typeof vi.fn>[] = [];
  const compressed = new RecognitionCompressor(16_000).process(
    new Float32Array(16_000).fill(0.25),
  );
  pipeline.mockImplementation(() => {
    const failure = failures.shift();
    if (failure === "init") return Promise.reject(new Error("initialization failed"));
    const dispose = vi.fn();
    disposals.push(dispose);
    return Promise.resolve(
      Object.assign(
        (samples: Float32Array) => {
          // 再試行でも、一度だけ圧縮した同じ音声を受け取る。
          expect(samples).toEqual(compressed);
          if (failure === "run") return Promise.reject(new Error("device lost"));
          if (failure === "corrupt") {
            return Promise.resolve({
              text: "Washreu의 fest Bom safer par españ。".repeat(5),
            });
          }
          return Promise.resolve(output);
        },
        { dispose },
      ),
    );
  });

  const result = await transcribeInBrowser(
    1,
    2,
    "ja",
    new AbortController().signal,
    vi.fn(),
  );

  expect(
    pipeline.mock.calls.map(([, requestedModel, options]) => [
      requestedModel,
      options.device,
      options.dtype,
    ]),
  ).toEqual(
    dtypes.map((dtype) => [
      dtype === "q4" ? turbo : base,
      dtype === "q8" ? "wasm" : "webgpu",
      dtype,
    ]),
  );
  expect(result).toMatchObject({
    model,
    transcription: text,
    transcription_segments: [{ text, start: 0.1, end: 0.9 }],
  });
  expect(terminated).toHaveBeenCalledTimes(dtypes.length);
  for (const dispose of disposals) expect(dispose).toHaveBeenCalledOnce();
});

it("honors the small standard model and reuses it for sequential audio", async () => {
  const terminated = await installWorker(() => Promise.resolve({}));
  const { BrowserTranscriptionSession } = await import("./browserTranscription");
  const recognize = Object.assign(vi.fn().mockResolvedValue(output), {
    dispose: vi.fn(),
  });
  pipeline.mockResolvedValue(recognize);
  const session = new BrowserTranscriptionSession();
  const signal = new AbortController().signal;
  const onAttempt = vi.fn();
  try {
    for (const item of [2, 3]) {
      const result = await transcribeInBrowser(1, item, "ja", signal, undefined, {
        mode: "standard",
        model: "small",
        session,
        onAttempt,
      });
      expect(result.transcription).toBe(text);
    }
    expect(pipeline).toHaveBeenCalledExactlyOnceWith(
      "automatic-speech-recognition",
      "onnx-community/whisper-tiny",
      expect.objectContaining({
        device: "wasm",
        dtype: "q8",
        revision: "ff41770",
      }),
    );
    expect(onAttempt.mock.calls).toEqual([["wasm-tiny"], ["wasm-tiny"]]);
    expect(recognize).toHaveBeenCalledTimes(2);
  } finally {
    session.dispose();
  }
  expect(terminated).toHaveBeenCalledOnce();
});

it("stops after cancellation during WebGPU initialization", async () => {
  const terminated = await installWorker(() => Promise.resolve({}));
  const controller = new AbortController();
  pipeline.mockImplementation(() => {
    controller.abort();
    return new Promise<never>(() => {});
  });

  await expect(
    transcribeInBrowser(1, 2, "ja", controller.signal, vi.fn()),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(pipeline).toHaveBeenCalledOnce();
  expect(terminated).toHaveBeenCalledOnce();
});

it("detects inference without token progress and releases the stalled worker", async () => {
  vi.useFakeTimers();
  try {
    const terminated = await installWorker();
    pipeline.mockResolvedValue(
      Object.assign(
        vi.fn().mockImplementation(() => new Promise<never>(() => {})),
        {
          dispose: vi.fn(),
        },
      ),
    );
    const transcription = transcribeInBrowser(
      1,
      2,
      "ja",
      new AbortController().signal,
      vi.fn(),
      {
        mode: "standard",
      },
    );
    const result = expect(transcription).rejects.toMatchObject({
      failure: { stage: "inference", code: "no_progress", attempt: "wasm" },
    });
    await vi.advanceTimersByTimeAsync(90_000);
    await result;
    expect(terminated).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("settles a pending request when its reusable worker is disposed", async () => {
  const terminated = await installWorker();
  const session = new BrowserTranscriptionSession();
  const progress = vi.fn<(message: string) => void>();
  pipeline.mockResolvedValue(
    Object.assign(
      vi.fn().mockImplementation(() => new Promise<never>(() => {})),
      {
        dispose: vi.fn(),
      },
    ),
  );
  let inferenceStarted: (() => void) | undefined;
  const started = new Promise<void>((resolve) => {
    inferenceStarted = resolve;
  });
  progress.mockImplementation((message) => {
    if (message.includes("推論")) inferenceStarted?.();
  });
  const transcription = transcribeInBrowser(
    1,
    2,
    "ja",
    new AbortController().signal,
    progress,
    {
      mode: "standard",
      session,
    },
  );
  await started;
  session.dispose();
  await expect(transcription).rejects.toMatchObject({ name: "AbortError" });
  expect(terminated).toHaveBeenCalledOnce();
});

it("rejects an unreadable worker message without waiting for the watchdog", async () => {
  const terminate = vi.fn();
  vi.stubGlobal(
    "Worker",
    class {
      onmessageerror?: (event: MessageEvent) => void;
      postMessage() {
        this.onmessageerror?.(new MessageEvent("messageerror"));
      }
      terminate = terminate;
    },
  );

  await expect(
    transcribeInBrowser(1, 2, "ja", new AbortController().signal, undefined, {
      mode: "standard",
    }),
  ).rejects.toMatchObject({
    failure: { stage: "worker", code: "message_error", attempt: "wasm" },
  });
  expect(terminate).toHaveBeenCalledOnce();
});

it("命名のみの区間は端末に保存した元ファイルの範囲だけを読み、元ファイルの版を返す", async () => {
  await installWorker(undefined);
  const recognize = vi.fn((samples: Float32Array) => {
    // 元ファイルの範囲を圧縮して文字起こしする（-6 dBFS の音は落ち着くと -12 dBFS）。
    expect(samples).toEqual(
      new RecognitionCompressor(16_000).process(new Float32Array(8_000).fill(0.5)),
    );
    expect(samples[7_999]).toBeCloseTo(0.2506, 3);
    return Promise.resolve(output);
  });
  pipeline.mockResolvedValue(Object.assign(recognize, { dispose: vi.fn() }));
  const file = new Blob(["source"]);

  const result = await transcribeInBrowser(
    1,
    2,
    "ja",
    new AbortController().signal,
    vi.fn(),
    {
      range: { file, sha256: "ab".repeat(32), startMs: 61_000, endMs: 61_500 },
    },
  );

  expect(decodeSourceRange).toHaveBeenCalledWith(
    file,
    61_000,
    61_500,
    expect.anything(),
  );
  expect(result).toMatchObject({ duration_ms: 500, source_sha256: "ab".repeat(32) });
});

it("分割済み音声も圧縮した音声で文字起こしする（ファイルは変えない）", async () => {
  await installWorker(undefined);
  const recognize = vi.fn((samples: Float32Array) => {
    expect(samples).toEqual(
      new RecognitionCompressor(16_000).process(new Float32Array(16_000).fill(0.25)),
    );
    return Promise.resolve(output);
  });
  pipeline.mockResolvedValue(Object.assign(recognize, { dispose: vi.fn() }));

  await transcribeInBrowser(1, 2, "ja", new AbortController().signal, vi.fn());

  expect(recognize).toHaveBeenCalledOnce();
});
