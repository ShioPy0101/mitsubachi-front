// @vitest-environment node

import { afterEach, expect, it, vi } from "vitest";
import type { AudioWaveform } from "./waveformPeaks";

const model = vi.hoisted(() => ({ inputs: [] as Float32Array[] }));

vi.mock("mediabunny", () => {
  // 0.1 秒ずつ、振幅 0.01（-40 dBFS）の 16 kHz モノラルの標本を 10 個返す。
  async function* samples() {
    for (let index = 0; index < 10; index++) {
      yield await Promise.resolve({
        timestamp: index * 0.1,
        numberOfFrames: 1600,
        numberOfChannels: 1,
        sampleRate: 16_000,
        copyTo: (destination: Float32Array) => destination.fill(0.01),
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

it("発話検出は圧縮した音声で行い、波形は元の音声のまま返す", async () => {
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
  // -40 dBFS はニーより下なので、メイクアップゲイン 12 dB だけ上がる。
  expect(model.inputs.length).toBeGreaterThan(0);
  expect(model.inputs[0][100]).toBeCloseTo(0.01 * Math.pow(10, 12 / 20), 4);
  expect(new Set(waveform.peaks)).toEqual(new Set([Math.round(0.01 * 255)]));
});
