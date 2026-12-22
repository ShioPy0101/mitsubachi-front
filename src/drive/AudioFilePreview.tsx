import { useQuery } from "@tanstack/react-query";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import "../aiMaterials/audioOrganizing.css";
import { AudioAnalysisDetails } from "../aiMaterials/AudioAnalysisDetails";
import { AudioWaveformTrack } from "../aiMaterials/AudioWaveformTrack";
import { formatAudioTime, loadAudioWaveform } from "../aiMaterials/audioWaveform";
import { waveformDisplayGain, type AudioWaveform } from "../aiMaterials/waveformPeaks";
import type { DriveItem } from "../api/schemas";
import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import {
  driveKeys,
  fetchAudioSplitRelations,
  streamUrl,
  type AudioSplitInterval,
} from "./api";
import {
  AudioTranscriptPanel,
  type TranscriptRun,
  type TranscriptSpan,
} from "./AudioTranscriptPanel";
import { transcriptPath, useMaterialSelection } from "./materialSelection";
import { audioPreviewLocation } from "./audioPreviewLocation";
import { playbackGain, usePlaybackGain, waveformPeak } from "./playbackVolume";

type View = { start: number; end: number };

// 拡大の上限（表示範囲の最短）。
const minimumViewMs = 5_000;

// 表示範囲を倍率 factor で拡大・縮小する。anchor の時刻は画面上の同じ位置に残す。全体以上になれば全体表示（undefined）。
function zoomView(
  view: View | undefined,
  fullMs: number,
  factor: number,
  anchor?: number,
) {
  const start = view?.start ?? 0;
  const end = view?.end ?? fullMs;
  const span = Math.max(Math.min(minimumViewMs, fullMs), (end - start) * factor);
  if (span >= fullMs) return undefined;
  const at = anchor ?? (start + end) / 2;
  const next = Math.max(
    0,
    Math.min(fullMs - span, at - ((at - start) * span) / (end - start)),
  );
  return { start: next, end: next + span };
}

// 表示範囲を deltaMs だけ横にずらす。全体表示ではずらさない。
function panView(view: View | undefined, fullMs: number, deltaMs: number) {
  if (!view) return undefined;
  const span = view.end - view.start;
  const start = Math.max(0, Math.min(fullMs - span, view.start + deltaMs));
  return { start, end: start + span };
}

// ms が表示範囲の外なら、範囲の幅を保ったまま ms が左寄りに入るように動かす。
function revealView(view: View | undefined, fullMs: number, ms: number) {
  if (!view || (ms >= view.start && ms <= view.end)) return view;
  return panView(view, fullMs, ms - (view.end - view.start) * 0.1 - view.start);
}

export function AudioFilePreview({
  organizationId,
  actor,
  item,
  startMs,
  showAnalysis,
}: {
  organizationId: number | null;
  actor?: number;
  item: DriveItem;
  startMs?: number;
  showAnalysis?: boolean;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const sourceUrl = streamUrl(organizationId, item.id);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const initialSeek = useRef(false);
  const stopAt = useRef<number | null>(null);
  const [segmentPlaybackFailed, setSegmentPlaybackFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [runId, setRunId] = useState<number>();
  const [segmentId, setSegmentId] = useState<number>();
  const [transcriptSpan, setTranscriptSpan] = useState<TranscriptSpan>();
  const [showSegments, setShowSegments] = useState(true);
  const [transcriptRun, setTranscriptRun] = useState<TranscriptRun>();
  const materialSelection = useMaterialSelection(
    transcriptPath(organizationId, item.id),
    actor,
    transcriptRun,
  );
  const relations = useQuery({
    queryKey: [
      ...driveKeys.detail(organizationId, item.id),
      "audio-split-relations",
      actor,
      page,
    ],
    queryFn: ({ signal }) =>
      fetchAudioSplitRelations(organizationId, item.id, page, signal),
    retry: false,
  });
  const activeRun =
    relations.data?.runs.find((run) => run.id === runId) ?? relations.data?.runs[0];
  const activeSegment = activeRun?.segments.find((segment) => segment.id === segmentId);
  const [progress, setProgress] = useState<{ item: number; waveform: AudioWaveform }>();
  const waveform = useQuery({
    queryKey: [
      "drive-audio-waveform",
      organizationId,
      actor,
      item.id,
      item.file_size,
      item.updated_at,
    ],
    queryFn: ({ signal }) =>
      loadAudioWaveform(organizationId, item.id, signal, (partial) =>
        setProgress({ item: item.id, waveform: partial }),
      ),
    enabled: duration > 0,
    staleTime: 300_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  // 読み終わるまでは、読んだところまでの波形を出す。
  const shownWaveform =
    waveform.data ?? (progress?.item === item.id ? progress.waveform : undefined);
  const fullMs = duration * 1000;
  const [view, setView] = useState<View>();
  const viewStart = view?.start ?? 0;
  const viewEnd = view?.end ?? fullMs;
  const position = (ms: number) => (100 * (ms - viewStart)) / (viewEnd - viewStart);
  const waveformArea = useRef<HTMLDivElement>(null);
  const latest = useRef({ full: fullMs, view });
  useEffect(() => {
    latest.current = { full: fullMs, view };
  }, [fullMs, view]);
  useEffect(() => {
    const area = waveformArea.current;
    if (!area) return;
    // 通常の縦スクロールは妨げない。Ctrl/Cmd＋ホイールで拡大・縮小、Shift＋ホイールとトラックパッドの横の動きで横スクロール。
    const wheel = (event: WheelEvent) => {
      const unit =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? area.clientWidth : 1;
      const rect = area.getBoundingClientRect();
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
      const next = panView(
        current,
        full,
        ((horizontal * unit) / rect.width) * (end - start),
      );
      latest.current.view = next;
      setView(next);
    };
    area.addEventListener("wheel", wheel, { passive: false });
    return () => area.removeEventListener("wheel", wheel);
  }, [duration]);

  const [autoVolume, setAutoVolume] = useState(false);
  const [autoVolumeFailed, setAutoVolumeFailed] = useState(false);
  const peak = waveformPeak(waveform.data);
  const gain = autoVolume && peak !== undefined ? playbackGain(peak) : 1;
  // ダウンロードにも同じ倍率を掛ける（音声全体の最大振幅から求めた 1 つの値。最大振幅が目標より大きければ負）。
  const exportGainDb = gain !== 1 ? Math.round(2000 * Math.log10(gain)) / 100 : 0;
  const connectPlaybackGain = usePlaybackGain(player, gain);
  const displayGain = useMemo(
    () => waveformDisplayGain(shownWaveform),
    [shownWaveform],
  );
  const toggleAutoVolume = (enabled: boolean) => {
    // ユーザー操作の中で Web Audio につなぐ（自動再生の制限で無音にならないように）。
    if (enabled && !connectPlaybackGain()) {
      setAutoVolumeFailed(true);
      return;
    }
    setAutoVolumeFailed(false);
    setAutoVolume(enabled);
  };

  useEffect(() => {
    const audio = player.current;
    if (audio && audio.getAttribute("src") !== sourceUrl) audio.src = sourceUrl;
    return () => {
      audio?.pause();
      audio?.removeAttribute("src");
      audio?.load();
    };
  }, [sourceUrl]);

  const updateDuration = (audio: HTMLAudioElement) => {
    const length = Number.isFinite(audio.duration) ? audio.duration : 0;
    setDuration(length);
    if (!initialSeek.current && length > 0 && startMs !== undefined) {
      initialSeek.current = true;
      audio.currentTime = Math.max(0, Math.min(length, startMs / 1000));
      setTime(audio.currentTime);
    }
  };
  const seek = (seconds: number) => {
    if (!player.current) return;
    stopAt.current = null;
    player.current.currentTime = Math.max(0, Math.min(duration, seconds));
    setTime(player.current.currentTime);
    setView((current) => revealView(current, fullMs, seconds * 1000));
  };

  const selectSegment = (segment: AudioSplitInterval) => {
    setSegmentId(segment.id);
    setSegmentPlaybackFailed(false);
    if (duration > 0) seek(segment.start_ms / 1000);
  };
  const playSegment = () => {
    if (!player.current || !activeSegment) return;
    seek(activeSegment.start_ms / 1000);
    stopAt.current = Math.min(duration, activeSegment.end_ms / 1000);
    setSegmentPlaybackFailed(false);
    void player.current.play().catch(() => {
      stopAt.current = null;
      setSegmentPlaybackFailed(true);
    });
  };
  const updateTime = (audio: HTMLAudioElement) => {
    if (stopAt.current !== null && audio.currentTime >= stopAt.current) {
      const end = stopAt.current;
      audio.pause();
      seek(end);
    } else {
      setTime(audio.currentTime);
      // 拡大中の再生は、再生位置が表示範囲から出たら追いかける。
      if (!audio.paused)
        setView((current) => revealView(current, fullMs, audio.currentTime * 1000));
    }
  };

  return (
    <div className="audio-file-preview">
      {duration > 0 && (
        <div className="audio-file-preview-waveform" ref={waveformArea}>
          <AudioWaveformTrack
            waveform={shownWaveform}
            durationMs={fullMs}
            viewStartMs={viewStart}
            viewEndMs={viewEnd}
            cursorMs={time * 1000}
            // 表示用の正規化（再生音量の自動調整とは別。再生・ダウンロードの音は変えない）。
            gain={displayGain}
            intervals={[
              ...(time > 0
                ? [{ start: 0, end: time * 1000, state: "done" as const }]
                : []),
              ...(transcriptSpan?.source_ranges.map(([start, end]) => ({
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
            value={Math.max(viewStart / 1000, Math.min(time, viewEnd / 1000))}
            onChange={(event) => seek(event.currentTarget.valueAsNumber)}
            aria-label="波形から再生位置を選択"
            aria-valuetext={`${formatAudioTime(time * 1000, 0)} / ${formatAudioTime(duration * 1000, 0)}`}
          />
          {showSegments && activeRun && (
            <div className="audio-file-preview-markers" aria-hidden="true">
              {activeRun.segments
                .filter(
                  ({ start_ms, end_ms }) => start_ms < viewEnd && end_ms > viewStart,
                )
                .map((segment) => (
                  <button
                    key={segment.id}
                    type="button"
                    tabIndex={-1}
                    title={segment.name}
                    data-selected={activeSegment?.id === segment.id}
                    style={{
                      left: `${position(Math.max(viewStart, segment.start_ms))}%`,
                      width: `${position(Math.min(viewEnd, segment.end_ms)) - position(Math.max(viewStart, segment.start_ms))}%`,
                    }}
                    onClick={() => selectSegment(segment)}
                  />
                ))}
            </div>
          )}
          {materialSelection.ranges && (
            // ダウンロードする素材区間。素材区間の一覧のチェックボックスと同じ選択。
            <div className="audio-file-preview-materials" aria-hidden="true">
              {materialSelection.ranges
                .filter(
                  ({ start_ms, end_ms }) => start_ms < viewEnd && end_ms > viewStart,
                )
                .map((range) => (
                  <button
                    key={range.id}
                    type="button"
                    tabIndex={-1}
                    title={`${formatAudioTime(range.start_ms)}–${formatAudioTime(range.end_ms)}`}
                    disabled={!range.downloadable}
                    data-selected={
                      range.downloadable && materialSelection.isSelected(range.id)
                    }
                    style={{
                      left: `${position(Math.max(viewStart, range.start_ms))}%`,
                      width: `${position(Math.min(viewEnd, range.end_ms)) - position(Math.max(viewStart, range.start_ms))}%`,
                    }}
                    onClick={() =>
                      materialSelection.setSelected(
                        [range.id],
                        !materialSelection.isSelected(range.id),
                      )
                    }
                  />
                ))}
            </div>
          )}
        </div>
      )}
      {!waveform.data && (
        <p role="status">
          {waveform.isError
            ? "波形を表示できません。音声は再生できます。"
            : shownWaveform
              ? `波形を読み込み中（${formatAudioTime(shownWaveform.durationMs, 0)} まで）`
              : "波形を読み込み中"}
        </p>
      )}
      <audio
        ref={player}
        className="preview-media"
        src={sourceUrl}
        // 音量の自動調整で Web Audio に通すため、別オリジンの API でも資格情報付きの CORS で読む。
        crossOrigin="use-credentials"
        controls
        preload="metadata"
        aria-label="音声プレイヤー"
        onLoadedMetadata={(event) => updateDuration(event.currentTarget)}
        onDurationChange={(event) => updateDuration(event.currentTarget)}
        onTimeUpdate={(event) => updateTime(event.currentTarget)}
        onSeeked={(event) => setTime(event.currentTarget.currentTime)}
      />
      <div className="audio-file-preview-toolbar">
        <label className="audio-file-preview-switch">
          <input
            type="checkbox"
            role="switch"
            checked={autoVolume}
            disabled={peak === undefined}
            onChange={(event) => toggleAutoVolume(event.currentTarget.checked)}
          />
          音量を自動調整
        </label>
        {autoVolumeFailed && (
          <span role="status">このブラウザでは音量を自動調整できません。</span>
        )}
        {duration > 0 && (
          <div className="audio-file-preview-zoom" role="group" aria-label="波形の表示">
            {view && (
              <span>
                {formatAudioTime(view.start, 0)}–{formatAudioTime(view.end, 0)} を表示中
              </span>
            )}
            <IconButton
              label="縮小"
              disabled={!view}
              onClick={() => setView(zoomView(view, fullMs, 2))}
            >
              <ZoomOut size={18} aria-hidden="true" />
            </IconButton>
            <IconButton
              label="拡大"
              disabled={viewEnd - viewStart <= Math.min(minimumViewMs, fullMs)}
              onClick={() => setView(zoomView(view, fullMs, 0.5, time * 1000))}
            >
              <ZoomIn size={18} aria-hidden="true" />
            </IconButton>
            <IconButton
              label="全体を表示"
              disabled={!view}
              onClick={() => setView(undefined)}
            >
              <Maximize2 size={18} aria-hidden="true" />
            </IconButton>
          </div>
        )}
      </div>
      <AudioTranscriptPanel
        key={`${organizationId}:${item.id}`}
        organizationId={organizationId}
        itemId={item.id}
        actor={actor}
        timeMs={time * 1000}
        selection={materialSelection}
        gainDb={exportGainDb}
        onRunChange={setTranscriptRun}
        fallback={
          showAnalysis && organizationId !== null ? (
            <AudioAnalysisDetails organizationId={organizationId} itemId={item.id} />
          ) : null
        }
        onSelect={(span) => {
          setTranscriptSpan(span);
          if (span) seek(span.start_ms / 1000);
        }}
      />
      {relations.data?.source && (
        <Link
          to={audioPreviewLocation(
            organizationId,
            relations.data.source.id,
            relations.data.source.start_ms,
          )}
        >
          元音声を開く（{relations.data.source.name}・
          {formatAudioTime(relations.data.source.start_ms, 0)}）
        </Link>
      )}
      {activeRun && (
        <section className="audio-file-preview-splits" aria-label="分割された素材">
          <div className="audio-file-preview-split-actions">
            <label>
              <input
                type="checkbox"
                checked={showSegments}
                onChange={(event) => setShowSegments(event.currentTarget.checked)}
              />
              分割区間を波形に表示
            </label>
            {relations.data &&
              (relations.data.runs.length > 1 ||
                page > 1 ||
                relations.data.next_page) && (
                <label>
                  分割履歴
                  <select
                    value={activeRun.id}
                    onChange={(event) => {
                      setRunId(Number(event.currentTarget.value));
                      setSegmentId(undefined);
                    }}
                  >
                    {relations.data.runs.map((run) => (
                      <option key={run.id} value={run.id}>
                        {new Date(run.created_at).toLocaleString("ja-JP")}（
                        {run.segments.length} 件）
                      </option>
                    ))}
                  </select>
                </label>
              )}
            {page > 1 && (
              <button type="button" onClick={() => setPage(page - 1)}>
                新しい履歴
              </button>
            )}
            {relations.data?.next_page && (
              <button type="button" onClick={() => setPage(page + 1)}>
                古い履歴
              </button>
            )}
            {activeRun.folder && (
              <Link
                to={
                  organizationId === null
                    ? `/drive/folder/${activeRun.folder.id}`
                    : `/organizations/${organizationId}/drive/folder/${activeRun.folder.id}`
                }
              >
                生成先を開く
              </Link>
            )}
          </div>
          <ul>
            {activeRun.segments.map((segment) => (
              <li key={segment.id}>
                <Button
                  type="button"
                  variant="ghost"
                  aria-pressed={activeSegment?.id === segment.id}
                  onClick={() => selectSegment(segment)}
                >
                  {formatAudioTime(segment.start_ms)}–{formatAudioTime(segment.end_ms)}{" "}
                  {segment.name}
                </Button>
                <Link to={audioPreviewLocation(organizationId, segment.id)}>
                  素材を開く
                </Link>
              </li>
            ))}
          </ul>
          {activeSegment && (
            <Button
              variant="secondary"
              disabled={duration <= 0 || activeSegment.start_ms >= duration * 1000}
              type="button"
              onClick={playSegment}
            >
              選択区間を再生
            </Button>
          )}
          {segmentPlaybackFailed && (
            <p role="status">プレイヤーの再生ボタンから続行してください。</p>
          )}
        </section>
      )}
    </div>
  );
}
