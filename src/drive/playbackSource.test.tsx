import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { usePlaybackSource } from "./playbackSource";

function Player({
  type = "audio/mpeg",
  id = 1,
}: {
  type?: string | null;
  id?: number;
}) {
  const { src, controlsList, onError } = usePlaybackSource(
    type,
    `/items/${id}/playback`,
    `/items/${id}/stream`,
  );
  return (
    <audio
      aria-label="player"
      src={src}
      controlsList={controlsList}
      onError={(event) => onError(event.currentTarget)}
    />
  );
}

const player = () => screen.getByLabelText<HTMLAudioElement>("player");

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("probably");
});

it("plays the seek-accurate copy of an MP3 and does not offer to save it", () => {
  render(<Player />);
  expect(player()).toHaveAttribute("src", "/items/1/playback");
  expect(player()).toHaveAttribute("controlslist", "nodownload");
});

it.each(["audio/wav", "audio/flac", null])("plays the original of %s", (type) => {
  render(<Player type={type} />);
  expect(player()).toHaveAttribute("src", "/items/1/stream");
  expect(player()).not.toHaveAttribute("controlslist");
});

it("plays the original in a browser that cannot play MP3 in MP4", () => {
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
  render(<Player />);
  expect(player()).toHaveAttribute("src", "/items/1/stream");
});

it("falls back to the original only for the file whose copy could not be loaded", () => {
  const { rerender } = render(<Player />);
  fireEvent.error(player());
  expect(player()).toHaveAttribute("src", "/items/1/stream");
  rerender(<Player id={2} />);
  expect(player()).toHaveAttribute("src", "/items/2/playback");
});

it("keeps the copy when an error occurs after it was loaded", () => {
  render(<Player />);
  Object.defineProperty(player(), "readyState", {
    value: HTMLMediaElement.HAVE_METADATA,
  });
  fireEvent.error(player());
  expect(player()).toHaveAttribute("src", "/items/1/playback");
});
