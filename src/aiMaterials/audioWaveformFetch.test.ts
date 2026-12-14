import { expect, it, vi } from "vitest";
import { boundedAudioRangeFetch } from "./audioWaveformFetch";

it("rejects a full download for the large-file waveform", async () => {
  const fetcher = boundedAudioRangeFetch(() =>
    Promise.resolve(new Response("whole file")),
  );
  await expect(fetcher("https://example.test/audio")).rejects.toThrow(/range requests/);
});

it("caps total waveform bytes across range requests", async () => {
  const fetcher = boundedAudioRangeFetch(
    () => Promise.resolve(new Response(new Uint8Array(4), { status: 206 })),
    7,
  );
  const first = await fetcher("https://example.test/audio");
  expect((await first.arrayBuffer()).byteLength).toBe(4);
  const second = await fetcher("https://example.test/audio");
  await expect(second.arrayBuffer()).rejects.toThrow(/byte limit/);
});

it("caps the number of waveform range requests", async () => {
  const upstream = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response("a", { status: 206 }));
  const fetcher = boundedAudioRangeFetch(upstream, 100, 1);
  expect(await (await fetcher("https://example.test/audio")).text()).toBe("a");
  await expect(fetcher("https://example.test/audio")).rejects.toThrow(/range limit/);
  expect(upstream).toHaveBeenCalledTimes(1);
});
