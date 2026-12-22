import { useId, useMemo } from "react";
import { formatAudioTime } from "./audioWaveform";
import { peakColumns, type AudioWaveform } from "./waveformPeaks";

export type WaveformInterval = {
  start: number;
  end: number;
  state: "done" | "running" | "pending" | "failed";
};

function timeTicks(startMs: number, endMs: number) {
  const spacing = (endMs - startMs) / 5;
  const power = 10 ** Math.floor(Math.log10(spacing));
  const step =
    ([1, 2, 5, 10].find((factor) => factor * power >= spacing) ?? 10) * power;
  const ticks = [startMs];
  for (
    let tick = (Math.floor(startMs / step) + 1) * step;
    tick < endMs - step / 2;
    tick += step
  )
    ticks.push(tick);
  return ticks.concat(endMs);
}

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
}: {
  waveform?: AudioWaveform;
  intervals: WaveformInterval[];
  durationMs: number;
  cursorMs?: number;
  // 再生音量に掛けている倍率。波形の高さにも同じ倍率を掛ける。
  gain?: number;
  // 拡大したときに表示する範囲。省略すると全体。
  viewStartMs?: number;
  viewEndMs?: number;
}) {
  const id = useId();
  const span = Math.max(1, viewEndMs - viewStartMs);
  const x = (ms: number) =>
    Math.max(0, Math.min(width, ((ms - viewStartMs) / span) * width));
  const path = useMemo(() => {
    if (!waveform) return undefined;
    // 読み込み途中の波形は、読んだところまでだけ描く。
    const end = Math.min(viewEndMs, waveform.durationMs);
    const count = Math.ceil(
      (columns * (end - viewStartMs)) / (viewEndMs - viewStartMs),
    );
    if (count <= 0) return "";
    return Array.from(
      peakColumns(
        waveform,
        viewStartMs,
        viewStartMs + (count * (viewEndMs - viewStartMs)) / columns,
        count,
      ),
      (peak, index) => {
        const position = ((index + 0.5) * width) / columns;
        const amplitude = Math.min(peak * gain, 1) * (middle - 3);
        return `M${position.toFixed(2)} ${(middle - amplitude).toFixed(2)}V${(middle + amplitude).toFixed(2)}`;
      },
    ).join(" ");
  }, [gain, waveform, viewStartMs, viewEndMs]);
  const cursor =
    cursorMs === undefined || cursorMs < viewStartMs || cursorMs > viewEndMs
      ? undefined
      : x(cursorMs) / 10;
  const ticks = timeTicks(viewStartMs, viewEndMs);

  return (
    <div className="audio-waveform" aria-hidden="true">
      <div className="audio-waveform-plot">
        <svg viewBox={`0 0 ${width} ${middle * 2}`} preserveAspectRatio="none">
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
                      height={middle * 2}
                    />
                  ))}
              </clipPath>
            ))}
          </defs>
          <rect
            className="audio-waveform-active-fill"
            width={width}
            height={middle * 2}
            clipPath={`url(#${id}-running)`}
          />
          <path className="audio-waveform-center" d={`M0 ${middle}H${width}`} />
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
              index === 0 ? "start" : index === ticks.length - 1 ? "end" : undefined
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
