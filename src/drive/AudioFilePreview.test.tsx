import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { loadAudioWaveform } from "../aiMaterials/audioWaveform";
import { AudioFilePreview } from "./AudioFilePreview";

vi.mock("../aiMaterials/audioWaveform", async (original) => ({
  ...(await original<typeof import("../aiMaterials/audioWaveform")>()),
  loadAudioWaveform: vi.fn(),
}));

function openPreview() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <AudioFilePreview
        organizationId={13}
        actor={7}
        item={{ id: 53, item_type: "file", name: "案内", file_size: 10_000 }}
      />
    </QueryClientProvider>,
  );
  const audio = screen.getByLabelText<HTMLAudioElement>("音声プレイヤー");
  Object.defineProperty(audio, "duration", { value: 120 });
  fireEvent.loadedMetadata(audio);
  return audio;
}

beforeEach(() => {
  vi.mocked(loadAudioWaveform).mockReset();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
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
