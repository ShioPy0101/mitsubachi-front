import type { ChannelOutput, ChannelUse } from "./audioDownload";

// 左右で違う形の波形（実際の音声ではなく模式図）。L と R の色は、どの図でも変えない。
const waves = [
  [0.4, 0.8, 1, 0.55, 0.85, 0.35, 0.65],
  [0.7, 0.35, 0.6, 1, 0.45, 0.8, 0.4],
];
const step = 5;
const laneHeight = 16;
const laneCenters = [12, 34];
const waveWidth = waves[0].length * step;

// colors は棒ごとに順に使う色。2色なら、左右を合成したことを表す。
function Wave({
  x,
  y,
  shape,
  colors,
  muted = false,
}: {
  x: number;
  y: number;
  shape: number;
  colors: number[];
  muted?: boolean;
}) {
  return (
    <g className={muted ? "audio-channel-figure-muted" : undefined}>
      {waves[shape].map((peak, index) => (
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

function Lanes({ x, use }: { x: number; use: ChannelUse }) {
  return ["left", "right"].map((side, index) => (
    <g key={side}>
      <text className="option-figure-note" x={x} y={laneCenters[index] + 4}>
        {side === "left" ? "L" : "R"}
      </text>
      <Wave
        x={x + 12}
        y={laneCenters[index]}
        shape={index}
        colors={[index]}
        muted={use !== "both" && use !== side}
      />
    </g>
  ));
}

const height = 46;

/** 左右のうち、使う側を示す。 */
export function ChannelUseFigure({ use }: { use: ChannelUse }) {
  return (
    <svg
      className="option-figure audio-channel-figure audio-channel-figure-use"
      viewBox={`0 0 ${waveWidth + 12} ${height}`}
      aria-hidden="true"
    >
      <Lanes x={0} use={use} />
    </svg>
  );
}

/** 元のチャンネルが、書き出す音声のどのチャンネルになるかを示す。mono は元の音声がモノラル。 */
export function ChannelOutputFigure({
  output,
  use,
  mono,
}: {
  output: ChannelOutput;
  use: ChannelUse;
  mono: boolean;
}) {
  const middle = height / 2;
  const right = waveWidth + 40;
  const side = use === "right" ? 1 : 0;
  const single = output === "mono" || (output === "source" && mono);
  // 1つのチャンネルから作る音声は、どのチャンネルも同じ波形と色になる。
  const same = mono || (output !== "source" && use !== "both");
  return (
    <svg
      className="option-figure audio-channel-figure"
      viewBox={`0 0 ${right + waveWidth} ${height}`}
      aria-hidden="true"
    >
      {mono ? (
        <Wave x={12} y={middle} shape={0} colors={[0]} />
      ) : (
        <Lanes x={0} use={output === "source" ? "both" : use} />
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
          colors={same ? [side] : [0, 1]}
        />
      ) : (
        laneCenters.map((y, index) => (
          <Wave
            key={y}
            x={right}
            y={y}
            shape={same ? side : index}
            colors={[same ? side : index]}
          />
        ))
      )}
    </svg>
  );
}
