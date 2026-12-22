// @vitest-environment node

import { afterEach, expect, it, vi } from "vitest";
import type { AudioWaveform } from "./waveformPeaks";

const model = vi.hoisted(() => ({ inputs: [] as Float32Array[] }));

vi.mock("mediabunny", () => {
  // 0.1 秒ずつ、16 kHz モノラルの標本を 10 個返す。前半は振幅 0.01（-40 dBFS）、後半は 0.04（-28 dBFS）。
  async function* samples() {
    for (let index = 0; index < 10; index++) {
      yield await Promise.resolve({
        timestamp: index * 0.1,
        numberOfFrames: 1600,
        numberOfChannels: 1,
        sampleRate: 16_000,
        copyTo: (destination: Float32Array) =>
          destination.fill(index < 5 ? 0.01 : 0.04),
        close: vi.fn(),
      });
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

vi.mock("onnxruntime-web/wasm", () => {
  class Tensor {
    constructor(
      _type: string,
      readonly data: Float32Array,
    ) {}
    dispose() {}
  }
  return {
    env: { wasm: {} },
    Tensor,
    InferenceSession: {
      create: () =>
        Promise.resolve({
          run: ({ input }: { input: Tensor }) => {
            model.inputs.push(Float32Array.from(input.data));
            return Promise.resolve({
              output: new Tensor("float32", Float32Array.of(0)),
              hn: new Tensor("float32", new Float32Array(128)),
              cn: new Tensor("float32", new Float32Array(128)),
            });
          },
          release: () => Promise.resolve(),
        }),
    },
  };
});

afterEach(() => vi.unstubAllGlobals());

it("発話検出は前処理した音声で行い、波形は元の音声のまま返す", async () => {
  const worker = {
    postMessage: vi.fn(),
    onmessage: null as null | ((event: MessageEvent) => Promise<void>),
  };
  vi.stubGlobal("self", worker);
  await import("./browserVad.worker");

  await worker.onmessage!(
    new MessageEvent("message", {
      data: { file: new Blob(["audio"]), maxDurationMs: 60_000, maxSegments: 100 },
    }),
  );

  const { waveform } = worker.postMessage.mock.lastCall![0] as {
    waveform: AudioWaveform;
  };
  // 2:1 の圧縮で 0.01 は 0.1、0.04 は 0.2 になる。ピーク 0.2 を -1 dBFS にする倍率は、
  // 1 回目の読み込みで音声全体から求めてあるので、最初のフレームから掛かる。
  const gain = Math.pow(10, -1 / 20) / 0.2;
  expect(model.inputs.length).toBe(11);
  expect(model.inputs[0][100]).toBeCloseTo(0.1 * gain, 4);
  expect(model.inputs[8][100]).toBeCloseTo(0.2 * gain, 4);
  expect(new Set(waveform.peaks)).toEqual(
    new Set([Math.round(0.01 * 255), Math.round(0.04 * 255)]),
  );
});
