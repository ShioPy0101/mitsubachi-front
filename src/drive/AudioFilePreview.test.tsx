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
    peaks: new Uint8Array([80, 128]),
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
    peaks: new Uint8Array([80, 128]),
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
