import type { ChannelOutput, ChannelUse } from "./audioDownload";

// 左右で違う形の波形（実際の音声ではなく模式図）。L と R の色は、どの図でも変えず、3つ目以降のチャンネルは別の1色にする。
const waves = [
  [0.4, 0.8, 1, 0.55, 0.85, 0.35, 0.65],
  [0.7, 0.35, 0.6, 1, 0.45, 0.8, 0.4],
];
const step = 5;
const height = 46;
const stereoLanes = { centers: [12, 34], height: 16 };
const waveWidth = waves[0].length * step;
const channelColor = (index: number) => Math.min(index, 2);

// 3チャンネル以上は、同じ高さの図に収まるように段を細くする。8つ（7.1ch）を超える分は描かない。
function lanesFor(channelCount: number) {
  if (channelCount <= 2) return stereoLanes;
  const count = Math.min(channelCount, 8);
  const pitch = height / count;
  return {
    centers: Array.from({ length: count }, (_, index) => (index + 0.5) * pitch),
    height: pitch - 1.5,
  };
}

// colors は棒ごとに順に使う色。2色以上なら、それらのチャンネルを合成したことを表す。
function Wave({
  x,
  y,
  shape,
  colors,
  laneHeight = stereoLanes.height,
  muted = false,
}: {
  x: number;
  y: number;
  shape: number;
  colors: number[];
  laneHeight?: number;
  muted?: boolean;
}) {
  return (
    <g className={muted ? "audio-channel-figure-muted" : undefined}>
      {waves[shape % waves.length].map((peak, index) => (
        <rect
          key={index}
          className={`option-figure-material-${colors[index % colors.length]}`}
          x={x + index * step}
          y={y - (peak * laneHeight) / 2}
          width={3}
          height={peak * laneHeight}
          rx={1.5}
        />
      ))}
    </g>
  );
}

// 段が細くなる3チャンネル以上では、L と R の文字は重なるので色だけで示す。
function Lanes({
  x,
  use,
  channelCount,
}: {
  x: number;
  use: ChannelUse;
  channelCount: number;
}) {
  const lanes = lanesFor(channelCount);
  const used = use === "left" ? 0 : 1;
  return lanes.centers.map((y, index) => (
    <g key={y}>
      {channelCount <= 2 && (
        <text className="option-figure-note" x={x} y={y + 4}>
          {index === 0 ? "L" : "R"}
        </text>
      )}
      <Wave
        x={x + 12}
        y={y}
        shape={index}
        colors={[channelColor(index)]}
        laneHeight={lanes.height}
        muted={use !== "both" && index !== used}
      />
    </g>
  ));
}

/** 元のチャンネルのうち、使うものを示す。 */
export function ChannelUseFigure({
  use,
  channelCount = 2,
}: {
  use: ChannelUse;
  channelCount?: number;
}) {
  return (
    <svg
      className="option-figure audio-channel-figure audio-channel-figure-use"
      viewBox={`0 0 ${waveWidth + 12} ${height}`}
      aria-hidden="true"
    >
      <Lanes x={0} use={use} channelCount={channelCount} />
    </svg>
  );
}

/** 元のチャンネルが、書き出す音声のどのチャンネルになるかを示す。channelCount は元の音声のチャンネル数。 */
export function ChannelOutputFigure({
  output,
  use,
  channelCount = 2,
}: {
  output: ChannelOutput;
  use: ChannelUse;
  channelCount?: number;
}) {
  const middle = height / 2;
  const right = waveWidth + 40;
  const mono = channelCount === 1;
  const side = use === "right" ? 1 : 0;
  const single = output === "mono" || (output === "source" && mono);
  // 1つのチャンネルから作る音声は、どのチャンネルも同じ波形と色になる。
  const same = mono || (output !== "source" && use !== "both");
  const surround = channelCount > 2;
  const lanes = output === "source" ? lanesFor(channelCount) : stereoLanes;
  const laneColors = (index: number) => {
    if (same) return [side];
    // 3つ目以降のチャンネルは、ステレオにすると左右の両方に混ざる。
    return output === "stereo" && surround ? [index, 2] : [channelColor(index)];
  };
  return (
    <svg
      className="option-figure audio-channel-figure"
      viewBox={`0 0 ${right + waveWidth} ${height}`}
      aria-hidden="true"
    >
      {mono ? (
        <Wave x={12} y={middle} shape={0} colors={[0]} />
      ) : (
        <Lanes
          x={0}
          use={output === "source" ? "both" : use}
          channelCount={channelCount}
        />
      )}
      <path
        className="option-figure-arrow"
        d={`M${waveWidth + 18} ${middle}h14m-5 -4l5 4l-5 4`}
      />
      {single ? (
        <Wave
          x={right}
          y={middle}
          shape={same ? side : 0}
          colors={same ? [side] : surround ? [0, 1, 2] : [0, 1]}
        />
      ) : (
        lanes.centers.map((y, index) => (
          <Wave
            key={y}
            x={right}
            y={y}
            shape={same ? side : index}
            colors={laneColors(index)}
            laneHeight={lanes.height}
          />
        ))
      )}
    </svg>
  );
}
