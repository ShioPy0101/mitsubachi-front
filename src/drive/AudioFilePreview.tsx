import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import "../aiMaterials/audioOrganizing.css";
import { AudioAnalysisDetails } from "../aiMaterials/AudioAnalysisDetails";
import { formatAudioTime, loadAudioWaveform } from "../aiMaterials/audioWaveform";
import type { AudioWaveform } from "../aiMaterials/waveformPeaks";
import type { DriveItem } from "../api/schemas";
import { Button } from "../components/Button";
import { useSaveViewedTranscript } from "../offline/useOfflineTranscripts";
import {
  driveKeys,
  fetchAudioSplitRelations,
  playbackUrl,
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
import { AudioWaveformView } from "./AudioWaveformView";
import { usePlaybackSource } from "./playbackSource";
import { playbackGain, usePlaybackGain, waveformPeak } from "./playbackVolume";

export function AudioFilePreview({
  organizationId,
  actor,
  item,
  startMs,
  showAnalysis,
  readOnly = false,
  readOnlyNote,
  renderActions,
}: {
  organizationId: number | null;
  actor?: number;
  item: DriveItem;
  startMs?: number;
  showAnalysis?: boolean;
  // 解析結果の編集を出さない。
  readOnly?: boolean;
  readOnlyNote?: string;
  // 音声の上に置く、ファイルの操作。解析結果のある音声では、ダウンロードの設定を開く openDownload を渡す。
  renderActions?: (download: {
    openDownload?: () => void;
    pending: boolean;
  }) => ReactNode;
}) {
  const location = useLocation();
  useSaveViewedTranscript(organizationId, item.id);
  const player = useRef<HTMLAudioElement>(null);
  const source = usePlaybackSource(
    item.content_type,
    playbackUrl(organizationId, item.id),
    streamUrl(organizationId, item.id),
  );
  const sourceUrl = source.src;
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
  const [transcriptPending, setTranscriptPending] = useState(organizationId !== null);
  const [downloadOpen, setDownloadOpen] = useState(false);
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
  // 改名やタグの変更でも updated_at は変わる。開いている間に音声の中身は変わらないので、
  // 開いた時点の値を使い続け、大きな音声の波形を読み直さない。
  const [openedVersion] = useState(item.updated_at);
  const [progress, setProgress] = useState<{ item: number; waveform: AudioWaveform }>();
  const waveform = useQuery({
    queryKey: [
      "drive-audio-waveform",
      organizationId,
      actor,
      item.id,
      item.file_size,
      openedVersion,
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
  // 詳細を表示している素材（一覧・右側）と、波形の上で押して詳細を開く素材。ダウンロードの対象とは別。
  const [detailId, setDetailId] = useState<number>();
  const [focusMaterial, setFocusMaterial] = useState<{ id: number; key: number }>();

  const [autoVolume, setAutoVolume] = useState(false);
  const [autoVolumeFailed, setAutoVolumeFailed] = useState(false);
  const peak = waveformPeak(waveform.data);
  const gain = autoVolume && peak !== undefined ? playbackGain(peak) : 1;
  const connectPlaybackGain = usePlaybackGain(player, gain);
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
    }
  };

  return (
    <>
      {renderActions?.({
        openDownload: transcriptRun && (() => setDownloadOpen(true)),
        pending: transcriptPending,
      })}
      <div className="audio-file-preview">
        {duration > 0 && (
          <AudioWaveformView
            player={player}
            durationMs={fullMs}
            timeMs={time * 1000}
            waveform={shownWaveform}
            displayGain={gain}
            activeRanges={transcriptSpan?.source_ranges}
            materials={materialSelection.ranges}
            isDownloadTarget={materialSelection.isSelected}
            detailId={detailId}
            onPickMaterial={(id, ms) => {
              // 押した位置から再生し（素材の先頭に戻さない）、その素材の詳細を開く。
              seek(ms / 1000);
              setDetailId(id);
              setTranscriptSpan(undefined);
              setFocusMaterial((current) => ({ id, key: (current?.key ?? 0) + 1 }));
            }}
            markers={
              showSegments && activeRun
                ? activeRun.segments.map((segment) => ({ ...segment }))
                : undefined
            }
            activeMarkerId={activeSegment?.id}
            onPickMarker={(marker) => {
              const segment = activeRun?.segments.find(({ id }) => id === marker.id);
              if (segment) selectSegment(segment);
            }}
            onSeek={seek}
          />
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
          controlsList={source.controlsList}
          preload="metadata"
          aria-label="音声プレイヤー"
          onError={(event) => source.onError(event.currentTarget)}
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
        </div>
        <AudioTranscriptPanel
          key={`${organizationId}:${item.id}`}
          organizationId={organizationId}
          itemId={item.id}
          actor={actor}
          timeMs={time * 1000}
          selection={materialSelection}
          readOnly={readOnly}
          readOnlyNote={readOnlyNote}
          autoVolume={autoVolume}
          waveform={waveform.data}
          downloadOpen={downloadOpen}
          onDownloadClose={() => setDownloadOpen(false)}
          onRunChange={setTranscriptRun}
          onPendingChange={setTranscriptPending}
          fallback={
            showAnalysis && organizationId !== null ? (
              <AudioAnalysisDetails organizationId={organizationId} itemId={item.id} />
            ) : null
          }
          focusMaterial={focusMaterial}
          onMaterialChange={setDetailId}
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
              location,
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
                分割位置を波形に表示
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
                  保存先フォルダを開く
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
                    {formatAudioTime(segment.start_ms)}–
                    {formatAudioTime(segment.end_ms)} {segment.name}
                  </Button>
                  <Link
                    to={audioPreviewLocation(
                      organizationId,
                      segment.id,
                      undefined,
                      location,
                    )}
                  >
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
                選んだ素材を再生
              </Button>
            )}
            {segmentPlaybackFailed && (
              <p role="status">プレイヤーの再生ボタンから続行してください。</p>
            )}
          </section>
        )}
      </div>
    </>
  );
}
