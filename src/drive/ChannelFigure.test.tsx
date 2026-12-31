import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import type { ChannelOutput, ChannelUse } from "./audioDownload";
import { ChannelOutputFigure, ChannelUseFigure } from "./ChannelFigure";

// 矢印の左（元の音声）と右（書き出す音声）の、波形ごとの色。
function waves(output: ChannelOutput, use: ChannelUse, channelCount: number) {
  const { container } = render(
    <ChannelOutputFigure output={output} use={use} channelCount={channelCount} />,
  );
  const arrow = container.querySelector("path")!;
  const before: string[] = [];
  const after: string[] = [];
  for (const group of container.querySelectorAll("g")) {
    const bars = [...group.children].filter(({ tagName }) => tagName === "rect");
    if (!bars.length) continue;
    const colors = new Set(bars.map((bar) => bar.getAttribute("class")!.slice(-1)));
    const isAfter =
      arrow.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING;
    (isAfter ? after : before).push([...colors].sort().join(""));
  }
  return { before, after };
}

it.each<[number, ChannelOutput, ChannelUse, string[], string[]]>([
  [1, "source", "both", ["0"], ["0"]],
  [1, "stereo", "both", ["0"], ["0", "0"]],
  [2, "source", "both", ["0", "1"], ["0", "1"]],
  [2, "mono", "both", ["0", "1"], ["01"]],
  [2, "stereo", "both", ["0", "1"], ["0", "1"]],
  [2, "stereo", "right", ["0", "1"], ["1", "1"]],
  [6, "source", "both", ["0", "1", "2", "2", "2", "2"], ["0", "1", "2", "2", "2", "2"]],
  [6, "mono", "both", ["0", "1", "2", "2", "2", "2"], ["012"]],
  [6, "stereo", "both", ["0", "1", "2", "2", "2", "2"], ["02", "12"]],
  [6, "stereo", "left", ["0", "1", "2", "2", "2", "2"], ["0", "0"]],
])(
  "%d チャンネルの %s・%s を、実際の変換と同じ構成で描く",
  (count, output, use, before, after) => {
    expect(waves(output, use, count)).toEqual({ before, after });
  },
);

it("3チャンネル以上で片側を選ぶと、ほかのチャンネルをすべて薄くする", () => {
  const { container } = render(<ChannelUseFigure use="right" channelCount={6} />);
  expect(container.querySelectorAll(".audio-channel-figure-muted")).toHaveLength(5);
});
