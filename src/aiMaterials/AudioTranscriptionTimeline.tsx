import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AudioWaveformTrack, type WaveformInterval } from "./AudioWaveformTrack";
import type { AudioJob } from "./audioJobs";
import { audioWaveformKey, formatAudioTime, loadAudioWaveform } from "./audioWaveform";
import {
  driveAudioAnalysesKey,
  fetchDriveAudioAnalyses,
} from "./driveAudioAnalysisApi";

function formatRange(start: number, end: number) {
  return `${formatAudioTime(start)} – ${formatAudioTime(end)}`;
}

export function AudioTranscriptionTimeline({
  organizationId,
  actor,
  job,
  activeSegmentId,
}: {
  organizationId: number;
  actor?: number;
  job: AudioJob;
  activeSegmentId?: number;
}) {
  const cloud = job.processing_options?.transcription === "cloud";
  const splitComplete = job.state === "completed";
  const correctionEnabled = job.processing_options?.gemini === true;
  const individualCorrection =
    correctionEnabled && job.processing_options?.collection_pipeline !== "two_stage";
  const { data, isError, refetch } = useQuery({
    queryKey: driveAudioAnalysesKey(organizationId, job.id, actor),
    queryFn: () => fetchDriveAudioAnalyses(organizationId, job.id),
    // 区間解析 API は素材分割が完了したジョブのみ取得できる。
    enabled: splitComplete,
    refetchInterval: ({ state }) =>
      ((cloud || correctionEnabled) && job.analysis_running) ||
      state.data?.data.some(
        ({ analysis }) =>
          (cloud &&
            (analysis?.transcription_state === "queued" ||
              analysis?.transcription_state === "running")) ||
          (individualCorrection &&
            (analysis?.summary_state === "queued" ||
              analysis?.summary_state === "running")),
      )
        ? 2000
        : false,
  });
  useEffect(() => {
    // ジョブ側の監視が完了を先に受け取った場合も、最後の文字起こし結果を取得する。
    if (splitComplete && (cloud || correctionEnabled)) void refetch();
  }, [
    cloud,
    correctionEnabled,
    splitComplete,
    job.transcribed_count,
    job.naming_count,
    job.analysis_running,
    job.collection_review?.state,
    job.collection_review?.syntax_count,
    refetch,
  ]);

  const waveformArea = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    const area = waveformArea.current;
    if (!area || typeof IntersectionObserver === "undefined") return;
    // 複数のジョブを展開しても、画面外の元音声は一斉に取得しない。
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setInView(true);
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, []);
  const waveform = useQuery({
    queryKey: audioWaveformKey(organizationId, job.id, actor),
    queryFn: ({ signal }) => loadAudioWaveform(organizationId, job.source_id, signal),
    enabled: inView && (cloud || Boolean(data?.data.length)),
    staleTime: Infinity,
    retry: false,
  });

  const segments = data?.data ?? [];
  const intervals: WaveformInterval[] = segments.map(
    ({ id, start_ms, end_ms, analysis }) => ({
      start: start_ms,
      end: end_ms,
      state:
        analysis?.transcription_state === "succeeded"
          ? "done"
          : id === activeSegmentId || analysis?.transcription_state === "running"
            ? "running"
            : analysis?.transcription_state === "failed"
              ? "failed"
              : "pending",
    }),
  );
  const completed = segments.filter(
    ({ analysis }) => analysis?.transcription_state === "succeeded",
  );
  const latest = completed.sort(
    (first, second) =>
      (Date.parse(second.analysis?.transcribed_at ?? "") || 0) -
        (Date.parse(first.analysis?.transcribed_at ?? "") || 0) ||
      second.end_ms - first.end_ms,
  )[0];
  const running = intervals.filter(({ state }) => state === "running");
  const end =
    waveform.data?.durationMs ?? Math.max(1, ...intervals.map(({ end }) => end));
  const corrected = correctionEnabled
    ? completed
        .filter(
          ({ analysis }) =>
            analysis?.collection_transcription?.trim() ||
            (analysis?.summary_state === "succeeded" &&
              analysis.corrected_transcription?.trim()),
        )
        .sort(
          (first, second) =>
            (Date.parse(second.analysis?.summarized_at ?? "") || 0) -
              (Date.parse(first.analysis?.summarized_at ?? "") || 0) ||
            second.end_ms - first.end_ms,
        )[0]
    : undefined;
  const preview = (
    corrected?.analysis?.collection_transcription ??
    corrected?.analysis?.corrected_transcription
  )?.trim();

  return (
    <div
      className="audio-transcription-timeline"
      ref={waveformArea}
      role="group"
      aria-label="元音声の文字起こし区間"
    >
      {(cloud || segments.length > 0) && (
        <div className="audio-transcription-heading">
          <strong>
            文字起こし完了位置{" "}
            {latest ? <time>{formatAudioTime(latest.end_ms)}</time> : "—"}
          </strong>
          {segments.length > 0 && (
            <span>
              {completed.length} / {segments.length} 区間完了
            </span>
          )}
        </div>
      )}
      {(waveform.data || segments.length > 0) && (
        <AudioWaveformTrack
          waveform={waveform.data}
          intervals={intervals}
          durationMs={end}
          cursorMs={latest?.end_ms}
        />
      )}
      {segments.length === 0 ? (
        <>
          <span role="status">
            {!splitComplete
              ? "素材分割の完了を待っています。"
              : isError
                ? "文字起こし区間を取得できませんでした。"
                : data
                  ? "表示できる文字起こし区間がありません。"
                  : "文字起こし区間を読み込み中"}
          </span>
          {cloud && !waveform.data && (
            <span role="status">
              {waveform.isError ? "波形を表示できません" : "波形を読み込み中"}
            </span>
          )}
        </>
      ) : (
        <>
          <div className="audio-transcription-legend">
            <span data-state="done">処理済み</span>
            <span data-state="running">処理中</span>
            <span data-state="pending">未処理</span>
            <span data-state="outside">対象外</span>
            {intervals.some(({ state }) => state === "failed") && (
              <span data-state="failed">失敗</span>
            )}
            {!waveform.data && (
              <span>
                {waveform.isError ? "波形を表示できません" : "波形を読み込み中"}
              </span>
            )}
          </div>
          {running.length > 0 && (
            <p className="audio-transcription-current">
              <strong>現在処理中</strong>
              <span>
                {running.map(({ start, end }) => formatRange(start, end)).join("、")}
              </span>
            </p>
          )}
          <div className="audio-transcription-preview" aria-live="polite">
            <div>
              <strong>直近の文字起こし</strong>
              {corrected && (
                <span>{formatRange(corrected.start_ms, corrected.end_ms)}</span>
              )}
            </div>
            <p>
              {preview ||
                (correctionEnabled
                  ? "補正結果はまだありません。"
                  : "このジョブは文字起こし補正の対象外です。")}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
