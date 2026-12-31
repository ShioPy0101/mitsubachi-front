import { useId, useMemo } from "react";
import { formatAudioTime } from "./audioWaveform";
import { peakColumns, type AudioWaveform } from "./waveformPeaks";

export type WaveformInterval = {
  start: number;
  end: number;
  state: "done" | "running" | "pending" | "failed";
};

// 目盛りの時刻。edges なら両端の時刻も出し、端の近くの目盛りは重ならないように省く。
// edges でないとき（拡大してスクロールする波形）は、きりのよい時刻の目盛りだけにして、スクロールで文字が変わらないようにする。
function timeTicks(startMs: number, endMs: number, edges = true) {
  const spacing = (endMs - startMs) / 5;
  const power = 10 ** Math.floor(Math.log10(spacing));
  const step =
    ([1, 2, 5, 10].find((factor) => factor * power >= spacing) ?? 10) * power;
  const margin = edges ? step / 2 : (endMs - startMs) * 0.04;
  const ticks = edges ? [startMs] : [];
  for (
    let tick = Math.ceil((startMs + margin) / step) * step;
    tick <= endMs - margin;
    tick += step
  )
    ticks.push(tick);
  return edges ? ticks.concat(endMs) : ticks;
}

// ステレオは L・R、それ以外は番号。3 チャンネル以上の並びは形式によって違うので、位置の名前は付けない。
const channelName = (index: number, count: number) =>
  count === 2 ? ["L", "R"][index] : String(index + 1);

const width = 1000;
// 表示範囲を何本の縦線で描くか。全体表示では従来の 720 区間と同じ見た目になる。
const columns = 720;
const middle = 28;
const states = ["pending", "failed", "done", "running"] as const;

export function AudioWaveformTrack({
  waveform,
  intervals,
  durationMs,
  cursorMs,
  gain = 1,
  viewStartMs = 0,
  viewEndMs = durationMs,
  edgeLabels = true,
  byChannel = false,
}: {
  waveform?: AudioWaveform;
  intervals: WaveformInterval[];
  durationMs: number;
  cursorMs?: number;
  // 波形の高さに掛ける倍率。省略すると元の振幅のまま。
  gain?: number;
  // 拡大したときに表示する範囲。省略すると全体。
  viewStartMs?: number;
  viewEndMs?: number;
  // 目盛りに両端の時刻を出すか。拡大してスクロールする波形では出さない。
  edgeLabels?: boolean;
  // チャンネルごとの波形を上下に並べる。時間軸・再生位置・区間の表示は、すべてのチャンネルで1つ。
  byChannel?: boolean;
}) {
  const id = useId();
  const span = Math.max(1, viewEndMs - viewStartMs);
  const x = (ms: number) =>
    Math.max(0, Math.min(width, ((ms - viewStartMs) / span) * width));
  const lanes = (byChannel && waveform?.channels) || undefined;
  const laneCount = lanes?.length ?? 1;
  const height = middle * 2 * laneCount;
  const path = useMemo(() => {
    if (!waveform) return undefined;
    // 縦線の区切りを表示範囲の端ではなく決まった時刻の格子にそろえる。スクロールしても線の高さが揺れない。
    const columnMs = (viewEndMs - viewStartMs) / columns;
    const gridStart = Math.floor(viewStartMs / columnMs) * columnMs;
    // 読み込み途中の波形は、読んだところまでだけ描く。
    const end = Math.min(viewEndMs, waveform.durationMs);
    const count = Math.ceil((end - gridStart) / columnMs);
    if (count <= 0) return "";
    return (lanes ?? [waveform.peaks])
      .flatMap((peaks, lane) => {
        const center = middle * (lane * 2 + 1);
        return Array.from(
          peakColumns(
            { bucketMs: waveform.bucketMs, peaks },
            gridStart,
            gridStart + count * columnMs,
            count,
          ),
          (peak, index) => {
            const position =
              ((gridStart + (index + 0.5) * columnMs - viewStartMs) * width) /
              (viewEndMs - viewStartMs);
            const amplitude = Math.min(peak * gain, 1) * (middle - 3);
            return `M${position.toFixed(2)} ${(center - amplitude).toFixed(2)}V${(center + amplitude).toFixed(2)}`;
          },
        );
      })
      .join(" ");
  }, [gain, waveform, lanes, viewStartMs, viewEndMs]);
  const cursor =
    cursorMs === undefined || cursorMs < viewStartMs || cursorMs > viewEndMs
      ? undefined
      : x(cursorMs) / 10;
  const ticks = timeTicks(viewStartMs, viewEndMs, edgeLabels);

  return (
    <div className="audio-waveform" aria-hidden="true">
      <div className="audio-waveform-plot">
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
          <defs>
            {path && <path id={`${id}-peaks`} d={path} strokeWidth={1.2} />}
            {states.map((state) => (
              <clipPath key={state} id={`${id}-${state}`}>
                {intervals
                  .filter((interval) => interval.state === state)
                  .map(({ start, end }) => (
                    <rect
                      key={`${start}-${end}`}
                      x={x(start)}
                      width={x(end) - x(start)}
                      height={height}
                    />
                  ))}
              </clipPath>
            ))}
          </defs>
          <rect
            className="audio-waveform-active-fill"
            width={width}
            height={height}
            clipPath={`url(#${id}-running)`}
          />
          {Array.from({ length: laneCount }, (_, lane) => (
            <path
              key={lane}
              className="audio-waveform-center"
              d={`M0 ${middle * (lane * 2 + 1)}H${width}`}
            />
          ))}
          {path ? (
            <>
              <use href={`#${id}-peaks`} className="audio-waveform-outside" />
              {states.map((state) => (
                <use
                  key={state}
                  href={`#${id}-peaks`}
                  data-state={state}
                  clipPath={`url(#${id}-${state})`}
                />
              ))}
            </>
          ) : (
            // デコードできない場合も、取得済みの区間位置は実時刻で表示する。
            states.map((state) => (
              <path
                key={state}
                className="audio-waveform-interval"
                data-state={state}
                d={`M0 ${middle}H${width}`}
                clipPath={`url(#${id}-${state})`}
              />
            ))
          )}
        </svg>
        {lanes?.map((_, lane) => (
          <span
            key={lane}
            className="audio-waveform-channel"
            style={{ top: `${(100 * (lane + 1)) / laneCount}%` }}
          >
            {channelName(lane, laneCount)}
          </span>
        ))}
        {cursor !== undefined && cursorMs !== undefined && (
          <>
            <span
              className="audio-waveform-cursor"
              style={{ left: `clamp(1px, ${cursor}%, 100% - 1px)` }}
            />
            <span
              className="audio-waveform-cursor-label"
              style={{ left: `clamp(2.4rem, ${cursor}%, 100% - 2.4rem)` }}
            >
              {formatAudioTime(cursorMs)}
            </span>
          </>
        )}
      </div>
      <div className="audio-waveform-ruler">
        {ticks.map((ms, index) => (
          <span
            key={ms}
            data-edge={
              !edgeLabels
                ? undefined
                : index === 0
                  ? "start"
                  : index === ticks.length - 1
                    ? "end"
                    : undefined
            }
            style={{ left: `${x(ms) / 10}%` }}
          >
            {formatAudioTime(ms, span < 10_000 ? 1 : 0)}
          </span>
        ))}
      </div>
    </div>
  );
}
