import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { loadAudioWaveform } from "../aiMaterials/audioWaveform";
import { AudioFilePreview } from "./AudioFilePreview";
import { fetchAudioSplitRelations } from "./api";

vi.mock("../aiMaterials/audioWaveform", async (original) => ({
  ...(await original<typeof import("../aiMaterials/audioWaveform")>()),
  loadAudioWaveform: vi.fn(),
}));
vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  fetchAudioSplitRelations: vi.fn(),
}));
const pauseAudio = vi.fn();

function openPreview(startMs?: number) {
  const client = new QueryClient();
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AudioFilePreview
            organizationId={13}
            actor={7}
            item={{ id: 53, item_type: "file", name: "案内", file_size: 10_000 }}
            startMs={startMs}
          />
        </MemoryRouter>
      </QueryClientProvider>
    </StrictMode>,
  );
  const audio = screen.getByLabelText<HTMLAudioElement>("音声プレイヤー");
  Object.defineProperty(audio, "duration", { value: 120 });
  fireEvent.loadedMetadata(audio);
  return audio;
}

beforeEach(() => {
  vi.mocked(loadAudioWaveform).mockReset();
  vi.mocked(fetchAudioSplitRelations).mockReset().mockResolvedValue({
    source: null,
    runs: [],
    next_page: null,
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  pauseAudio.mockClear();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pauseAudio);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});

it("synchronizes the selected split with the overlay and plays only its interval", async () => {
  vi.mocked(loadAudioWaveform).mockResolvedValue({
    durationMs: 120_000,
    bucketMs: 60_000,
    peaks: Float32Array.of(80, 128).map((peak) => peak / 255),
  });
  vi.mocked(fetchAudioSplitRelations).mockResolvedValue({
    source: null,
    runs: [
      {
        id: 1,
        created_at: "2026-12-14T00:00:00Z",
        folder: null,
        segments: [{ id: 71, name: "区間.mp3", start_ms: 30_000, end_ms: 45_000 }],
      },
    ],
    next_page: null,
  });
  const audio = openPreview();
  const item = await screen.findByRole("button", { name: /区間\.mp3/ });
  fireEvent.click(item);
  expect(audio.currentTime).toBe(30);
  expect(item).toHaveAttribute("aria-pressed", "true");
  const marker = screen.getByTitle("区間.mp3");
  expect(marker).toHaveAttribute("data-selected", "true");
  fireEvent.click(screen.getByRole("checkbox", { name: "分割区間を波形に表示" }));
  expect(screen.queryByTitle("区間.mp3")).toBeNull();
  expect(item).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("link", { name: "素材を開く" })).toHaveAttribute(
    "href",
    "/organizations/13/drive?audioPreview=71",
  );
  fireEvent.click(screen.getByRole("button", { name: "選択区間を再生" }));
  audio.currentTime = 46;
  fireEvent.timeUpdate(audio);
  expect(pauseAudio).toHaveBeenCalled();
  expect(audio.currentTime).toBe(45);
});

it("opens a source preview at the requested offset and links to its own source by ID", async () => {
  vi.mocked(fetchAudioSplitRelations).mockResolvedValue({
    source: { id: 92, name: "移動後の元音声.mp3", start_ms: 60_000, end_ms: 90_000 },
    runs: [],
    next_page: null,
  });
  vi.mocked(loadAudioWaveform).mockRejectedValue(new Error("Unavailable"));
  const audio = openPreview(8_000);
  expect(audio.currentTime).toBe(8);
  expect(await screen.findByRole("link", { name: /元音声を開く/ })).toHaveAttribute(
    "href",
    "/organizations/13/drive?audioPreview=92&audioAt=60000",
  );
});

it("seeks the audio and reflects native playback progress on its waveform", async () => {
  vi.mocked(loadAudioWaveform).mockResolvedValue({
    durationMs: 120_000,
    bucketMs: 60_000,
    peaks: Float32Array.of(80, 128).map((peak) => peak / 255),
  });
  const audio = openPreview();
  const slider = await screen.findByRole("slider", { name: "波形から再生位置を選択" });
  fireEvent.change(slider, { target: { value: "45" } });
  expect(audio.currentTime).toBe(45);
  audio.currentTime = 80;
  fireEvent.timeUpdate(audio);
  expect(slider).toHaveAttribute("aria-valuetext", "1:20 / 2:00");
  expect(loadAudioWaveform).toHaveBeenCalledWith(13, 53, expect.any(AbortSignal), {
    durationMs: 120_000,
    size: 10_000,
  });
});

it("preserves the native player when the waveform fails", async () => {
  vi.mocked(loadAudioWaveform).mockRejectedValue(new Error("Unsupported codec"));
  const audio = openPreview();
  expect(
    await screen.findByText("波形を表示できません。音声は再生できます。"),
  ).toBeVisible();
  expect(audio.controls).toBe(true);
  expect(audio.getAttribute("src")).toContain("/drive_items/53/stream");
});

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = "running";
  currentTime = 3;
  destination = {};
  sources: HTMLMediaElement[] = [];
  gain = {
    gain: { cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() },
    connect: vi.fn((node: unknown) => node),
  };
  close = vi.fn(() => Promise.resolve());
  resume = vi.fn(() => Promise.resolve());
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  createGain() {
    return this.gain;
  }
  createMediaElementSource(element: HTMLMediaElement) {
    this.sources.push(element);
    return { connect: (node: unknown) => node };
  }
}

const peaksPath = () =>
  document.querySelector("defs path")?.getAttribute("d") ?? "missing waveform";

it("normalizes the playback volume and the waveform by the whole file's peak while it plays", async () => {
  FakeAudioContext.instances = [];
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.mocked(loadAudioWaveform).mockResolvedValue({
    durationMs: 120_000,
    bucketMs: 60_000,
    peaks: Float32Array.of(0.05, 0.1),
  });
  const audio = openPreview();
  expect(audio.crossOrigin).toBe("use-credentials");
  const toggle = await screen.findByRole("switch", { name: "音量を自動調整" });
  await vi.waitFor(() => expect(toggle).toBeEnabled());
  // 切り替えるまでは Web Audio につながず、波形も元のまま（最大 0.1 は高さの 1 割）。
  expect(FakeAudioContext.instances).toHaveLength(0);
  expect(peaksPath()).toContain("M750.00 25.50V30.50");
  audio.currentTime = 80;
  fireEvent.timeUpdate(audio);
  pauseAudio.mockClear();

  fireEvent.click(toggle);
  const gain = Math.pow(10, -1 / 20) / Math.fround(0.1);
  const [context] = FakeAudioContext.instances;
  expect(context.sources).toEqual([audio]);
  expect(context.gain.gain.setTargetAtTime).toHaveBeenLastCalledWith(gain, 3, 0.005);
  // 波形にも同じ倍率：最大 0.1 は -1 dBFS（0.891）の高さになる。
  expect(peaksPath()).toContain("M750.00 5.72V50.28");
  expect(audio.currentTime).toBe(80);
  expect(pauseAudio).not.toHaveBeenCalled();

  fireEvent.click(toggle);
  expect(context.gain.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 3, 0.005);
  expect(peaksPath()).toContain("M750.00 25.50V30.50");
  expect(audio.currentTime).toBe(80);
  expect(pauseAudio).not.toHaveBeenCalled();
  expect(FakeAudioContext.instances).toHaveLength(1);
  vi.unstubAllGlobals();
});

it("leaves silence at its own volume", async () => {
  FakeAudioContext.instances = [];
  vi.stubGlobal("AudioContext", FakeAudioContext);
  vi.mocked(loadAudioWaveform).mockResolvedValue({
    durationMs: 120_000,
    bucketMs: 60_000,
    peaks: new Float32Array(2),
  });
  openPreview();
  const toggle = await screen.findByRole("switch", { name: "音量を自動調整" });
  await vi.waitFor(() => expect(toggle).toBeEnabled());
  fireEvent.click(toggle);
  expect(toggle).toBeChecked();
  // 無音は倍率 1（GainNode の初期値のまま）で、音量も波形も変えない。
  expect(FakeAudioContext.instances).toHaveLength(1);
  expect(
    FakeAudioContext.instances[0].gain.gain.setTargetAtTime,
  ).not.toHaveBeenCalled();
  expect(peaksPath()).toContain("M750.00 28.00V28.00");
  vi.unstubAllGlobals();
});

it("does not offer the toggle when only part of a large file was read", async () => {
  vi.mocked(loadAudioWaveform).mockResolvedValue({
    durationMs: 120_000,
    bucketMs: 1_000,
    peaks: Float32Array.of(0.1),
    sampled: true,
  });
  openPreview();
  expect(
    await screen.findByText(
      "大きいファイルでは、音声全体の音量を確認できないため使えません。",
    ),
  ).toBeVisible();
  expect(screen.getByRole("switch", { name: "音量を自動調整" })).toBeDisabled();
});
