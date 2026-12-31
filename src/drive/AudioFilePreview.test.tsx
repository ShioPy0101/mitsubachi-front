import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { loadAudioWaveform } from "../aiMaterials/audioWaveform";
import type { AudioWaveform } from "../aiMaterials/waveformPeaks";
import { AudioFilePreview } from "./AudioFilePreview";
import { fetchAudioSplitRelations } from "./api";

vi.mock("../aiMaterials/audioWaveform", async (original) => ({
  ...(await original<typeof import("../aiMaterials/audioWaveform")>()),
  loadAudioWaveform: vi.fn(),
}));
const request = vi.hoisted(() => vi.fn());
vi.mock("../api/client", async (original) => ({
  ...(await original<typeof import("../api/client")>()),
  apiRequest: request,
}));
vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  fetchAudioSplitRelations: vi.fn(),
}));
const pauseAudio = vi.fn();

function openPreview(startMs?: number, contentType?: string) {
  const client = new QueryClient();
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AudioFilePreview
            organizationId={13}
            actor={7}
            item={{
              id: 53,
              item_type: "file",
              name: "案内",
              file_size: 10_000,
              content_type: contentType,
            }}
            startMs={startMs}
            renderActions={({ openDownload }) =>
              openDownload && (
                <button type="button" onClick={openDownload}>
                  ダウンロード
                </button>
              )
            }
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
  request.mockReset().mockRejectedValue(new Error("offline"));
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
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal(
    this: HTMLDialogElement,
  ) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  });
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
  fireEvent.click(screen.getByRole("checkbox", { name: "分割位置を波形に表示" }));
  expect(screen.queryByTitle("区間.mp3")).toBeNull();
  expect(item).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("link", { name: "素材を開く" })).toHaveAttribute(
    "href",
    "/organizations/13/drive?audioPreview=71",
  );
  fireEvent.click(screen.getByRole("button", { name: "選んだ素材を再生" }));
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
  expect(loadAudioWaveform).toHaveBeenCalledWith(
    13,
    53,
    expect.any(AbortSignal),
    expect.any(Function),
  );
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

it("plays the seek-accurate copy of an MP3 while the waveform reads the original", () => {
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("probably");
  vi.mocked(loadAudioWaveform).mockRejectedValue(new Error("Unavailable"));
  const audio = openPreview(8_000, "audio/mpeg");
  expect(audio.getAttribute("src")).toContain("/drive_items/53/playback");
  expect(audio.crossOrigin).toBe("use-credentials");
  expect(audio.currentTime).toBe(8);
  expect(loadAudioWaveform).toHaveBeenCalledWith(
    13,
    53,
    expect.any(AbortSignal),
    expect.any(Function),
  );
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

it("applies the same gain to the playback volume and the waveform only while auto volume is on", async () => {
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
  // 切り替えるまでは Web Audio につながず、波形も元の振幅のまま描く。
  expect(FakeAudioContext.instances).toHaveLength(0);
  const original = peaksPath();
  expect(original).toContain("M250.69 26.75V29.25");
  expect(original).toContain("M750.69 25.50V30.50");
  audio.currentTime = 80;
  fireEvent.timeUpdate(audio);
  pauseAudio.mockClear();

  fireEvent.click(toggle);
  const gain = Math.pow(10, -1 / 20) / Math.fround(0.1);
  const [context] = FakeAudioContext.instances;
  expect(context.sources).toEqual([audio]);
  expect(context.gain.gain.setTargetAtTime).toHaveBeenLastCalledWith(gain, 3, 0.005);
  expect(peaksPath()).toContain("M250.69 16.86V39.14");
  expect(peaksPath()).toContain("M750.69 5.72V50.28");
  expect(audio.currentTime).toBe(80);
  expect(pauseAudio).not.toHaveBeenCalled();

  fireEvent.click(toggle);
  expect(context.gain.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 3, 0.005);
  expect(peaksPath()).toBe(original);
  expect(audio.currentTime).toBe(80);
  expect(pauseAudio).not.toHaveBeenCalled();
  expect(FakeAudioContext.instances).toHaveLength(1);
  vi.unstubAllGlobals();
});

it.each([
  {
    name: "raises a quiet recording",
    peaks: [0.05, 0.1],
    original: { main: "26.75V29.25", navigator: "25.50V30.50" },
    adjusted: { main: "16.86V39.14", navigator: "5.72V50.28" },
  },
  {
    name: "lowers a recording above the target peak",
    peaks: [0.5, 1],
    original: { main: "15.50V40.50", navigator: "3.00V53.00" },
    adjusted: { main: "16.86V39.14", navigator: "5.72V50.28" },
  },
])(
  "$name in both the main and the navigator waveform without loading it again",
  async ({ peaks, original, adjusted }) => {
    vi.stubGlobal("AudioContext", FakeAudioContext);
    vi.mocked(loadAudioWaveform).mockResolvedValue({
      durationMs: 120_000,
      bucketMs: 60_000,
      peaks: Float32Array.from(peaks),
    });
    openPreview();
    const toggle = await screen.findByRole("switch", { name: "音量を自動調整" });
    await vi.waitFor(() => expect(toggle).toBeEnabled());
    // ナビゲーションは拡大中だけ表示される。メインは前半（1 つ目の区間）だけになる。
    fireEvent.click(screen.getByRole("button", { name: "拡大" }));
    const navigator = screen.getByRole("slider", { name: "波形の表示範囲" });
    const expectWaveforms = (expected: { main: string; navigator: string }) => {
      expect(peaksPath()).toContain(`M500.69 ${expected.main}`);
      expect(navigator.querySelector("defs path")?.getAttribute("d")).toContain(
        `M750.69 ${expected.navigator}`,
      );
    };
    const loads = vi.mocked(loadAudioWaveform).mock.calls.length;

    expectWaveforms(original);
    fireEvent.click(toggle);
    expectWaveforms(adjusted);
    fireEvent.click(toggle);
    expectWaveforms(original);
    expect(loadAudioWaveform).toHaveBeenCalledTimes(loads);
    vi.unstubAllGlobals();
  },
);

it("チャンネル別の波形を、読み直さずに同じ時間軸で上下に並べる", async () => {
  vi.mocked(loadAudioWaveform).mockResolvedValue({
    durationMs: 120_000,
    bucketMs: 60_000,
    peaks: Float32Array.of(0.5, 0.25),
    channels: [Float32Array.of(1, 0), Float32Array.of(0, 0.5)],
  });
  const audio = openPreview();
  const display = within(await screen.findByRole("group", { name: "波形の表示" }));
  const merged = display.getByRole("button", { name: "統合" });
  const split = display.getByRole("button", { name: "チャンネル別" });
  expect(merged).toHaveAttribute("aria-pressed", "true");
  const original = peaksPath();
  expect(original).toContain("M250.69 15.50V40.50");
  expect(screen.queryByText("L")).toBeNull();
  audio.currentTime = 30;
  fireEvent.timeUpdate(audio);
  const loads = vi.mocked(loadAudioWaveform).mock.calls.length;

  fireEvent.click(split);
  // 1つの図の中に、L（上段）と R（下段）を描く。
  expect(peaksPath()).toContain("M250.69 3.00V53.00");
  expect(peaksPath()).toContain("M250.69 84.00V84.00");
  expect(peaksPath()).toContain("M750.69 28.00V28.00");
  expect(peaksPath()).toContain("M750.69 71.50V96.50");
  expect(screen.getByText("L")).toBeVisible();
  expect(screen.getByText("R")).toBeVisible();
  // 再生位置・シークは1つのまま。再生中の音声にも触れない。
  expect(document.querySelectorAll(".audio-waveform-cursor")).toHaveLength(1);
  expect(
    screen.getAllByRole("slider", { name: "波形から再生位置を選択" }),
  ).toHaveLength(1);
  expect(document.querySelectorAll("audio")).toHaveLength(1);
  expect(audio.currentTime).toBe(30);

  // 拡大しても、全体のナビゲーションは統合した波形のまま。
  fireEvent.click(screen.getByRole("button", { name: "拡大" }));
  expect(
    screen
      .getByRole("slider", { name: "波形の表示範囲" })
      .querySelector("defs path")
      ?.getAttribute("d"),
  ).toBe(original);
  fireEvent.click(screen.getByRole("button", { name: "全体を表示" }));
  fireEvent.click(merged);
  expect(peaksPath()).toBe(original);
  expect(loadAudioWaveform).toHaveBeenCalledTimes(loads);
});

it("ダウンロードの設定は再生中の音量の自動調整を引き継ぎ、変えても再生と波形には影響しない", async () => {
  FakeAudioContext.instances = [];
  vi.stubGlobal("AudioContext", FakeAudioContext);
  request.mockImplementation((path: string) =>
    Promise.resolve(
      path.includes("view=material_ranges")
        ? {
            data: {
              materials: [{ id: 1, start_ms: 0, end_ms: 10_000, downloadable: true }],
            },
          }
        : path.includes("/spans?")
          ? { data: { materials: [], next_page: null } }
          : {
              data: [
                {
                  id: 7,
                  created_at: "2026-12-23",
                  duration_ms: 120_000,
                  source_verified: true,
                  needs_retranscription: false,
                },
              ],
            },
    ),
  );
  vi.mocked(loadAudioWaveform).mockResolvedValue({
    durationMs: 120_000,
    bucketMs: 60_000,
    peaks: Float32Array.of(0.05, 0.1),
  });
  openPreview();
  const toggle = await screen.findByRole("switch", { name: "音量を自動調整" });
  await vi.waitFor(() => expect(toggle).toBeEnabled());
  fireEvent.click(toggle);
  const adjusted = peaksPath();
  await screen.findByText(/1\/1件/);
  fireEvent.click(screen.getByRole("button", { name: "ダウンロード" }));
  const dialog = within(screen.getByRole("dialog", { name: "ダウンロード" }));
  const setting = dialog.getByRole("switch", { name: "音量を自動調整する" });
  expect(setting).toBeChecked();
  const { setTargetAtTime } = FakeAudioContext.instances[0].gain.gain;
  setTargetAtTime.mockClear();
  fireEvent.click(setting);
  fireEvent.click(dialog.getByRole("radio", { name: "モノラル" }));
  expect(setting).not.toBeChecked();
  expect(toggle).toBeChecked();
  expect(peaksPath()).toBe(adjusted);
  expect(setTargetAtTime).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it("モノラルの音声には、波形の表示の切り替えを出さない", async () => {
  vi.mocked(loadAudioWaveform).mockResolvedValue({
    durationMs: 120_000,
    bucketMs: 60_000,
    peaks: Float32Array.of(0.5, 0.25),
  });
  openPreview();
  await waitFor(() => expect(peaksPath()).toBeTruthy());
  expect(screen.queryByRole("group", { name: "波形の表示" })).toBeNull();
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
  expect(peaksPath()).toContain("M750.69 28.00V28.00");
  vi.unstubAllGlobals();
});

it("draws the part read so far and offers the toggle only after the whole file is read", async () => {
  let finish: (waveform: AudioWaveform) => void = () => {};
  vi.mocked(loadAudioWaveform).mockImplementation(
    (_org, _item, _signal, onProgress) =>
      new Promise((resolve) => {
        onProgress?.({
          durationMs: 30_000,
          bucketMs: 1_000,
          peaks: new Float32Array(30).fill(0.5),
          partial: true,
        });
        finish = resolve;
      }),
  );
  openPreview();
  expect(await screen.findByText("波形を読み込み中（0:30 まで）")).toBeVisible();
  expect(screen.getByRole("switch", { name: "音量を自動調整" })).toBeDisabled();
  // 読んだ 30 秒（全体の 4 分の 1）だけ描く。
  const path = peaksPath() ?? "";
  expect(path).toContain("M0.69 15.50V40.50");
  expect(path).not.toContain("M250.69");
  finish({
    durationMs: 120_000,
    bucketMs: 1_000,
    peaks: new Float32Array(120).fill(0.5),
  });
  await vi.waitFor(() =>
    expect(screen.getByRole("switch", { name: "音量を自動調整" })).toBeEnabled(),
  );
  expect(peaksPath()).toContain("M999.31 15.50V40.50");
});

it("zooms and scrolls the waveform, keeps the download selection, and downloads even when the waveform fails", async () => {
  vi.mocked(loadAudioWaveform).mockRejectedValue(new Error("Unavailable"));
  const ranges = [
    { id: 1, start_ms: 10_000, end_ms: 20_000, downloadable: true },
    { id: 2, start_ms: 50_000, end_ms: 60_000, downloadable: true },
    { id: 3, start_ms: 100_000, end_ms: 110_000, downloadable: true },
  ];
  request.mockImplementation((path: string) => {
    if (path.endsWith("/exports")) return Promise.resolve({ data: { token: "t" } });
    if (path.includes("view=material_ranges"))
      return Promise.resolve({ data: { materials: ranges } });
    if (path.includes("/spans?"))
      return Promise.resolve({
        data: {
          materials: ranges.map((range) => ({
            ...range,
            source_ranges: [[range.start_ms, range.end_ms]],
            text: `素材${range.id}`,
            title: `素材${range.id}`,
            sentences: [],
          })),
          next_page: null,
        },
      });
    return Promise.resolve({
      data: [
        {
          id: 7,
          created_at: "2026-12-23",
          duration_ms: 120_000,
          source_verified: true,
          needs_retranscription: false,
        },
      ],
    });
  });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  openPreview();
  expect(
    await screen.findByText("波形を表示できません。音声は再生できます。"),
  ).toBeVisible();
  // 素材は波形の背景に重ねて表示する。ダウンロードの対象は一覧のチェックボックスと同じ状態。
  const overlay = await screen.findByTitle("素材 0:50.0–1:00.0");
  expect(overlay).toHaveAttribute("data-download", "true");
  const box = await screen.findByRole("checkbox", {
    name: "0:50.0からの素材をダウンロードする",
  });
  fireEvent.click(box);
  expect(overlay).toHaveAttribute("data-download", "false");

  const area = document.querySelector<HTMLElement>(".audio-file-preview-waveform")!;
  vi.spyOn(area, "getBoundingClientRect").mockReturnValue({
    left: 0,
    width: 1000,
    top: 0,
    height: 100,
    right: 1000,
    bottom: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  const seekBar = screen.getByRole<HTMLInputElement>("slider", {
    name: "波形から再生位置を選択",
  });
  // 全体表示では、ホイールはどれもページのスクロールに任せる。
  expect(fireEvent.wheel(area, { deltaY: 100 })).toBe(true);
  expect(fireEvent.wheel(area, { deltaY: 100, shiftKey: true })).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "拡大" }));
  expect(screen.getByText("0:00–1:00 を表示中")).toBeVisible();
  expect([seekBar.min, seekBar.max]).toEqual(["0", "60"]);
  expect(screen.queryByTitle("1:40.0–1:50.0")).toBeNull();
  // 縦のホイールは妨げず、Shift＋ホイールで横に動かす。
  expect(fireEvent.wheel(area, { deltaY: 100 })).toBe(true);
  expect(screen.getByText("0:00–1:00 を表示中")).toBeVisible();
  expect(fireEvent.wheel(area, { deltaY: 500, shiftKey: true })).toBe(false);
  expect(screen.getByText("0:30–1:30 を表示中")).toBeVisible();
  expect(fireEvent.wheel(area, { deltaX: -250 })).toBe(false);
  expect(screen.getByText("0:15–1:15 を表示中")).toBeVisible();
  // Ctrl＋ホイールでポインターの位置を中心に拡大。
  expect(fireEvent.wheel(area, { deltaY: -347, ctrlKey: true, clientX: 500 })).toBe(
    false,
  );
  expect(Number(seekBar.max) - Number(seekBar.min)).toBeCloseTo(30, 0);
  expect((Number(seekBar.max) + Number(seekBar.min)) / 2).toBeCloseTo(45, 0);
  // 拡大中は全体のナビゲーションに今の表示範囲を出し、キーボードやドラッグで動かせる（再生位置は変えない）。
  const navigator = screen.getByRole("slider", { name: "波形の表示範囲" });
  expect(navigator).toHaveAttribute(
    "aria-valuetext",
    screen.getByText(/を表示中/).textContent,
  );
  fireEvent.keyDown(navigator, { key: "Home" });
  expect(Number(seekBar.min)).toBe(0);
  expect(Number(seekBar.max)).toBeCloseTo(30, 0);
  // 拡大・スクロールしてもダウンロードの対象は変わらない。
  expect(screen.getByTitle("素材 0:10.0–0:20.0")).toHaveAttribute(
    "data-download",
    "true",
  );
  fireEvent.click(screen.getByRole("button", { name: "全体を表示" }));
  expect(screen.queryByText(/を表示中/)).toBeNull();
  expect(screen.queryByRole("slider", { name: "波形の表示範囲" })).toBeNull();
  expect([seekBar.min, seekBar.max]).toEqual(["0", "120"]);

  // 波形の上の素材を押すと、その位置から再生し、一覧と右側にその素材の詳細を出す。ダウンロードの対象は変えない。
  const audio = screen.getByLabelText<HTMLAudioElement>("音声プレイヤー");
  fireEvent.click(screen.getByTitle("素材 0:50.0–1:00.0"), { clientX: 0 });
  expect(audio.currentTime).toBe(50);
  expect(screen.getByTitle("素材 0:50.0–1:00.0")).toHaveAttribute(
    "data-detail",
    "true",
  );
  expect(screen.getByRole("button", { name: /素材2/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(box).not.toBeChecked();
  // 一覧で選び直すと、波形の上の詳細の表示も変わる。
  fireEvent.click(screen.getByRole("button", { name: /素材3/ }));
  expect(screen.getByTitle("素材 1:40.0–1:50.0")).toHaveAttribute(
    "data-detail",
    "true",
  );
  expect(screen.getByTitle("素材 0:50.0–1:00.0")).toHaveAttribute(
    "data-detail",
    "false",
  );

  fireEvent.click(screen.getByRole("button", { name: "ダウンロード" }));
  fireEvent.click(
    within(screen.getByRole("dialog", { name: "ダウンロード" })).getByRole("button", {
      name: "ダウンロード",
    }),
  );
  await vi.waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      expect.stringMatching(/\/exports$/),
      expect.objectContaining({
        body: {
          span_ids: [1, 3],
          selection: "materials",
          before_ms: 1000,
          after_ms: 1000,
        },
      }),
    ),
  );
  click.mockRestore();
});

it("開いたまま改名しても、波形を読み直さない", async () => {
  vi.mocked(loadAudioWaveform).mockResolvedValue({
    durationMs: 120_000,
    bucketMs: 60_000,
    peaks: Float32Array.of(0.5, 1),
  });
  const client = new QueryClient();
  const preview = (name: string, updatedAt: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AudioFilePreview
          organizationId={13}
          item={{ id: 53, item_type: "file", name, updated_at: updatedAt }}
        />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(preview("案内", "2026-12-20T00:00:00Z"));
  const audio = screen.getByLabelText<HTMLAudioElement>("音声プレイヤー");
  Object.defineProperty(audio, "duration", { value: 120 });
  fireEvent.loadedMetadata(audio);
  await waitFor(() => expect(loadAudioWaveform).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(screen.queryByText("波形を読み込み中")).not.toBeInTheDocument(),
  );

  rerender(preview("放送案内", "2026-12-28T00:00:00Z"));
  expect(screen.queryByText("波形を読み込み中")).not.toBeInTheDocument();
  expect(loadAudioWaveform).toHaveBeenCalledTimes(1);
});
