import { useId, useMemo } from "react";
import { formatAudioTime } from "./audioWaveform";
import type { AudioWaveform } from "./waveformPeaks";

export type WaveformInterval = {
  start: number;
  end: number;
  state: "done" | "running" | "pending" | "failed";
};

function timeTicks(durationMs: number) {
  const spacing = durationMs / 5;
  const power = 10 ** Math.floor(Math.log10(spacing));
  const step =
    ([1, 2, 5, 10].find((factor) => factor * power >= spacing) ?? 10) * power;
  const ticks = [0];
  for (let tick = step; tick < durationMs - step / 2; tick += step) ticks.push(tick);
  return ticks.concat(durationMs);
}

const width = 1000;
const middle = 28;
const states = ["pending", "failed", "done", "running"] as const;

export function AudioWaveformTrack({
  waveform,
  intervals,
  durationMs,
  cursorMs,
  gain = 1,
}: {
  waveform?: AudioWaveform;
  intervals: WaveformInterval[];
  durationMs: number;
  cursorMs?: number;
  // 再生音量に掛けている倍率。波形の高さにも同じ倍率を掛ける。
  gain?: number;
}) {
  const id = useId();
  const x = (ms: number) => Math.max(0, Math.min(width, (ms / durationMs) * width));
  const path = useMemo(
    () =>
      waveform
        ? Array.from(waveform.peaks, (peak, index) => {
            const ms = Math.min((index + 0.5) * waveform.bucketMs, waveform.durationMs);
            const position = Math.min(width, (ms / durationMs) * width);
            const amplitude = Math.min(peak * gain, 1) * (middle - 3);
            return `M${position.toFixed(2)} ${(middle - amplitude).toFixed(2)}V${(middle + amplitude).toFixed(2)}`;
          }).join(" ")
        : undefined,
    [durationMs, gain, waveform],
  );
  const cursor = cursorMs === undefined ? undefined : x(cursorMs) / 10;
  const ticks = timeTicks(durationMs);

  return (
    <div className="audio-waveform" aria-hidden="true">
      <div className="audio-waveform-plot">
        <svg viewBox={`0 0 ${width} ${middle * 2}`} preserveAspectRatio="none">
          <defs>
            {path && (
              <path
                id={`${id}-peaks`}
                d={path}
                strokeWidth={Math.max(1.2, x(waveform!.bucketMs) * 0.65)}
              />
            )}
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
            {formatAudioTime(ms, durationMs < 10_000 ? 1 : 0)}
          </span>
        ))}
      </div>
    </div>
  );
}
