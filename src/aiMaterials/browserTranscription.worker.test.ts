import { afterEach, expect, it, vi } from "vitest";
import { pipeline } from "@huggingface/transformers";

vi.mock("@huggingface/transformers", () => ({
  env: { backends: { onnx: {} } },
  pipeline: vi.fn(),
}));

afterEach(() => vi.unstubAllGlobals());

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
    vi.mocked(pipeline).mockResolvedValue(
      recognize as unknown as Awaited<ReturnType<typeof pipeline>>,
    );
    await import("./browserTranscription.worker");

    await worker.onmessage!(
      new MessageEvent("message", {
        data: { samples: new Float32Array(16_000), language: "ja" },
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
                "端末で有効な文字起こしを取得できませんでした。音声を確認し、必要ならクラウド方式を選択してください。",
            },
      ),
    );
    expect(recognize.dispose).toHaveBeenCalledOnce();
  },
);
