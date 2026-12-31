import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { AudioWaveformTrack } from "../aiMaterials/AudioWaveformTrack";
import { formatAudioTime } from "../aiMaterials/audioWaveform";
import type { AudioWaveform } from "../aiMaterials/waveformPeaks";
import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import {
  followLead,
  followView,
  minimumViewMs,
  moveView,
  revealView,
  zoomView,
  type View,
} from "./waveformView";

type Range = { id: number; start_ms: number; end_ms: number; downloadable: boolean };
type Marker = { id: number; start_ms: number; end_ms: number; name: string };

// 波形（詳細の確認用）と、拡大中の全体ナビゲーション（表示範囲の確認・移動）。素材は波形の背景に重ねて表示し、押すと詳細を開く。
export function AudioWaveformView({
  player,
  durationMs,
  timeMs,
  waveform,
  displayGain,
  activeRanges,
  materials,
  isDownloadTarget,
  detailId,
  onPickMaterial,
  markers,
  activeMarkerId,
  onPickMarker,
  onSeek,
}: {
  player: RefObject<HTMLAudioElement | null>;
  durationMs: number;
  // 停止中・シーク後の再生位置。再生中はプレイヤーから毎フレーム読む。
  timeMs: number;
  waveform?: AudioWaveform;
  // 聞こえる音量と波形の高さを一致させるため、再生音量と同じ倍率を渡す（自動調整が OFF なら 1）。
  displayGain: number;
  // 一覧で選んだ文章の元音声の範囲。
  activeRanges?: [number, number][];
  materials?: Range[];
  isDownloadTarget: (id: number) => boolean;
  // 一覧・右側で詳細を表示している素材。ダウンロードの対象とは別の状態。
  detailId?: number;
  onPickMaterial: (id: number, ms: number) => void;
  markers?: Marker[];
  activeMarkerId?: number;
  onPickMarker?: (marker: Marker) => void;
  onSeek: (seconds: number) => void;
}) {
  const fullMs = durationMs;
  const [view, setView] = useState<View>();
  // 表示だけの設定。再生する音声やダウンロードのチャンネル構成は変えない。
  const [byChannel, setByChannel] = useState(false);
  const channelCount = waveform?.channels?.length ?? 1;
  const lanes = byChannel ? channelCount : 1;
  const [playing, setPlaying] = useState(false);
  const [frameMs, setFrameMs] = useState(timeMs);
  const cursorMs = playing ? frameMs : timeMs;
  const viewStart = view?.start ?? 0;
  const viewEnd = view?.end ?? fullMs;
  const position = (ms: number) => (100 * (ms - viewStart)) / (viewEnd - viewStart);
  const area = useRef<HTMLDivElement>(null);
  const latest = useRef({ full: fullMs, view });
  // 手で表示範囲を動かしたら、再生位置が表示範囲の左 30% に入るまで（またはシーク・再生開始まで）追従を止める。
  const following = useRef(true);
  useEffect(() => {
    latest.current = { full: fullMs, view };
  }, [fullMs, view]);
  const changeView = (next: View | undefined, manual = false) => {
    if (manual) following.current = false;
    latest.current.view = next;
    setView(next);
  };

  // 再生中は毎フレーム再生位置を読み、波形・ナビゲーションを連続的にスクロールする。
  useEffect(() => {
    const audio = player.current;
    if (!audio) return;
    let frame = 0;
    let previous: { ms: number; at: number } | undefined;
    // プレイヤーの currentTime は数十ミリ秒ごとにしか進まないので、進んでいない間は経過時間から補って滑らかにする。
    let reported: { ms: number; at: number } | undefined;
    const tick = (at: number) => {
      const raw = audio.currentTime * 1000;
      if (!reported || raw !== reported.ms) reported = { ms: raw, at };
      const estimated = Math.min(
        raw + 250,
        Math.max(raw, reported.ms + (at - reported.at) * audio.playbackRate),
      );
      // 補った位置より実際の位置が少し遅れて届いても、戻さない（シークで大きく戻ったときだけ戻す）。
      const ms =
        previous && estimated < previous.ms && estimated > previous.ms - 300
          ? previous.ms
          : estimated;
      setFrameMs(ms);
      const { full, view: current } = latest.current;
      if (
        !following.current &&
        current &&
        ms >= current.start &&
        ms <= current.start + (current.end - current.start) * followLead
      )
        following.current = true;
      if (following.current) {
        const next = followView(
          current,
          full,
          ms,
          previous?.ms ?? ms,
          previous ? at - previous.at : 0,
        );
        if (next !== current) {
          latest.current.view = next;
          setView(next);
        }
      }
      previous = { ms, at };
      frame = requestAnimationFrame(tick);
    };
    const start = () => {
      following.current = true;
      setPlaying(true);
      cancelAnimationFrame(frame);
      previous = undefined;
      reported = undefined;
      frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      setPlaying(false);
    };
    // シーク（一覧からの選択・プレイヤーのシークバー・波形）で追従を再開する。停止中は、表示範囲の外なら
    // 倍率を変えずに左から 30% の位置へ動かす（再生中は次のフレームで追いかける）。
    const seeking = () => {
      following.current = true;
      if (!audio.paused) return;
      const { full, view: current } = latest.current;
      const next = revealView(current, full, audio.currentTime * 1000);
      if (next !== current) {
        latest.current.view = next;
        setView(next);
      }
    };
    audio.addEventListener("play", start);
    audio.addEventListener("pause", stop);
    audio.addEventListener("ended", stop);
    audio.addEventListener("seeking", seeking);
    return () => {
      cancelAnimationFrame(frame);
      audio.removeEventListener("play", start);
      audio.removeEventListener("pause", stop);
      audio.removeEventListener("ended", stop);
      audio.removeEventListener("seeking", seeking);
    };
  }, [player]);

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    // 通常の縦スクロールは妨げない。Ctrl/Cmd＋ホイールで拡大・縮小、Shift＋ホイールとトラックパッドの横の動きで横スクロール。
    const wheel = (event: WheelEvent) => {
      const unit =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1;
      const rect = element.getBoundingClientRect();
      const { full, view: current } = latest.current;
      const start = current?.start ?? 0;
      const end = current?.end ?? full;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const ratio = Math.max(
          0,
          Math.min(1, (event.clientX - rect.left) / rect.width),
        );
        const next = zoomView(
          current,
          full,
          Math.exp(event.deltaY * unit * 0.002),
          start + ratio * (end - start),
        );
        latest.current.view = next;
        setView(next);
        return;
      }
      const horizontal = event.shiftKey
        ? event.deltaY || event.deltaX
        : Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? event.deltaX
          : 0;
      // 全体表示では横に動かす先がないので、ページのスクロールに任せる。
      if (!horizontal || !current) return;
      event.preventDefault();
      following.current = false;
      const next = moveView(
        current,
        full,
        start + ((horizontal * unit) / rect.width) * (end - start),
      );
      latest.current.view = next;
      setView(next);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  // 拡大・縮小は再生位置（表示範囲の外なら中央）を画面上の同じ位置に残す。再生中は左 30% の位置を保つ。
  const anchor = cursorMs >= viewStart && cursorMs <= viewEnd ? cursorMs : undefined;
  const visible = <T extends { start_ms: number; end_ms: number }>(ranges: T[]) =>
    ranges.filter(({ start_ms, end_ms }) => start_ms < viewEnd && end_ms > viewStart);
  const place = (start: number, end: number) => ({
    left: `${position(Math.max(viewStart, start))}%`,
    width: `${position(Math.min(viewEnd, end)) - position(Math.max(viewStart, start))}%`,
  });

  return (
    <div className="audio-waveform-view">
      <div className="audio-waveform-header">
        <span className="audio-waveform-range" aria-live="off">
          {formatAudioTime(viewStart, 0)}–{formatAudioTime(viewEnd, 0)}
          {view ? " を表示中" : "（全体）"}
        </span>
        <div className="audio-waveform-tools">
          {channelCount > 1 && (
            <div
              className="audio-waveform-display"
              role="group"
              aria-label="波形の表示"
            >
              {[false, true].map((value) => (
                <Button
                  key={String(value)}
                  type="button"
                  variant="ghost"
                  aria-pressed={byChannel === value}
                  onClick={() => setByChannel(value)}
                >
                  {value ? "チャンネル別" : "統合"}
                </Button>
              ))}
            </div>
          )}
          <div
            className="audio-waveform-zoom"
            role="group"
            aria-label="波形の拡大・縮小"
          >
            <IconButton
              label="縮小"
              disabled={!view}
              onClick={() => changeView(zoomView(view, fullMs, 2, anchor))}
            >
              <ZoomOut size={20} aria-hidden="true" />
            </IconButton>
            <IconButton
              label="拡大"
              disabled={viewEnd - viewStart <= Math.min(minimumViewMs, fullMs)}
              onClick={() => changeView(zoomView(view, fullMs, 0.5, anchor))}
            >
              <ZoomIn size={20} aria-hidden="true" />
            </IconButton>
            <IconButton
              label="全体を表示"
              disabled={!view}
              onClick={() => changeView(undefined)}
            >
              <Maximize2 size={18} aria-hidden="true" />
            </IconButton>
          </div>
        </div>
      </div>
      <div
        className="audio-file-preview-waveform"
        ref={area}
        style={{ "--audio-waveform-lanes": lanes } as CSSProperties}
      >
        <AudioWaveformTrack
          waveform={waveform}
          durationMs={fullMs}
          viewStartMs={viewStart}
          viewEndMs={viewEnd}
          cursorMs={cursorMs}
          gain={displayGain}
          edgeLabels={!view}
          byChannel={byChannel}
          intervals={[
            ...(cursorMs > 0
              ? [{ start: 0, end: cursorMs, state: "done" as const }]
              : []),
            ...(activeRanges?.map(([start, end]) => ({
              start,
              end,
              state: "running" as const,
            })) ?? []),
          ]}
        />
        <input
          type="range"
          min={viewStart / 1000}
          max={viewEnd / 1000}
          step="any"
          value={Math.max(viewStart / 1000, Math.min(cursorMs / 1000, viewEnd / 1000))}
          onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
          aria-label="波形から再生位置を選択"
          aria-valuetext={`${formatAudioTime(cursorMs, 0)} / ${formatAudioTime(fullMs, 0)}`}
        />
        {materials && (
          // 素材：開始から終了まで波形の背景に重ねる。押した位置から再生し、その素材の詳細を開く。
          <div className="audio-file-preview-materials" aria-hidden="true">
            {visible(materials).map((range) => (
              <button
                key={range.id}
                type="button"
                tabIndex={-1}
                title={`素材 ${formatAudioTime(range.start_ms)}–${formatAudioTime(range.end_ms)}`}
                data-detail={detailId === range.id}
                data-download={range.downloadable && isDownloadTarget(range.id)}
                style={place(range.start_ms, range.end_ms)}
                onClick={(event) => {
                  const rect =
                    event.currentTarget.parentElement!.getBoundingClientRect();
                  const ratio = (event.clientX - rect.left) / rect.width;
                  const ms = Number.isFinite(ratio)
                    ? Math.max(
                        range.start_ms,
                        Math.min(
                          range.end_ms,
                          viewStart + ratio * (viewEnd - viewStart),
                        ),
                      )
                    : range.start_ms;
                  onPickMaterial(range.id, ms);
                }}
              />
            ))}
          </div>
        )}
        {markers && (
          <div className="audio-file-preview-markers" aria-hidden="true">
            {visible(markers).map((marker) => (
              <button
                key={marker.id}
                type="button"
                tabIndex={-1}
                title={marker.name}
                data-selected={activeMarkerId === marker.id}
                style={place(marker.start_ms, marker.end_ms)}
                onClick={() => onPickMarker?.(marker)}
              />
            ))}
          </div>
        )}
      </div>
      {view && (
        <WaveformNavigator
          fullMs={fullMs}
          view={view}
          cursorMs={cursorMs}
          waveform={waveform}
          gain={displayGain}
          materials={materials}
          detailId={detailId}
          onMove={(start) => changeView(moveView(view, fullMs, start), true)}
        />
      )}
    </div>
  );
}

// 音声全体のナビゲーション。今の表示範囲を枠で示し、枠をドラッグするか枠の外を押すと表示範囲を動かす（再生位置は変えない）。
function WaveformNavigator({
  fullMs,
  view,
  cursorMs,
  waveform,
  gain,
  materials,
  detailId,
  onMove,
}: {
  fullMs: number;
  view: View;
  cursorMs: number;
  waveform?: AudioWaveform;
  gain: number;
  materials?: Range[];
  detailId?: number;
  onMove: (start: number) => void;
}) {
  const span = view.end - view.start;
  const grab = useRef<number | null>(null);
  const percent = (ms: number) => `${(100 * ms) / fullMs}%`;
  const timeAt = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return ((event.clientX - rect.left) / rect.width) * fullMs;
  };
  return (
    <div
      className="audio-waveform-nav"
      role="slider"
      tabIndex={0}
      aria-label="波形の表示範囲"
      aria-valuemin={0}
      aria-valuemax={Math.round((fullMs - span) / 1000)}
      aria-valuenow={Math.round(view.start / 1000)}
      aria-valuetext={`${formatAudioTime(view.start, 0)}–${formatAudioTime(view.end, 0)} を表示中`}
      onKeyDown={(event) => {
        const step = { ArrowLeft: -0.25, ArrowRight: 0.25, PageUp: -1, PageDown: 1 }[
          event.key
        ];
        if (event.key === "Home") onMove(0);
        else if (event.key === "End") onMove(fullMs);
        else if (step === undefined) return;
        else onMove(view.start + step * span);
        event.preventDefault();
      }}
    >
      <div
        className="audio-waveform-nav-plot"
        onPointerDown={(event) => {
          const ms = timeAt(event);
          // 枠の中はつかんで動かす。枠の外は、その位置が枠の中央に来るように動かしてから続けてドラッグできる。
          grab.current =
            ms >= view.start && ms <= view.end ? ms - view.start : span / 2;
          if (grab.current === span / 2) onMove(ms - grab.current);
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (grab.current !== null) onMove(timeAt(event) - grab.current);
        }}
        onPointerUp={() => {
          grab.current = null;
        }}
        onPointerCancel={() => {
          grab.current = null;
        }}
      >
        <AudioWaveformTrack
          waveform={waveform}
          durationMs={fullMs}
          cursorMs={cursorMs}
          gain={gain}
          intervals={cursorMs > 0 ? [{ start: 0, end: cursorMs, state: "done" }] : []}
        />
        {materials && (
          <div className="audio-waveform-nav-materials" aria-hidden="true">
            {materials.map((range) => (
              <span
                key={range.id}
                data-detail={detailId === range.id}
                style={{
                  left: percent(range.start_ms),
                  width: percent(range.end_ms - range.start_ms),
                }}
              />
            ))}
          </div>
        )}
        <div
          className="audio-waveform-nav-window"
          aria-hidden="true"
          style={{ left: percent(view.start), width: percent(span) }}
        />
      </div>
    </div>
  );
}
