import { Check, LoaderCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "../components/Button";
import { AudioTranscriptionTimeline } from "./AudioTranscriptionTimeline";
import type { AudioJob } from "./audioJobs";
import { audioJobActive, type useAudioOrganizing } from "./useAudioOrganizing";
import "./audioOrganizing.css";

const labels = ["発話検出", "素材分割", "文字起こし", "自動命名", "全体補正"];

function AudioSteps({ job, running }: { job: AudioJob; running: boolean }) {
  const total = job.generated_count ?? 0;
  const transcribed = job.transcribed_count ?? 0;
  const named = job.naming_count ?? 0;
  const locations = [
    job.processing_options?.detection === "browser_vad" ? "ブラウザ" : "サーバー",
    "サーバー",
    job.processing_options?.transcription === "browser" ? "ブラウザ" : "クラウド",
    "クラウド",
    "クラウド・サーバー",
  ];
  const detectionDone =
    job.processing_options?.detection === "browser_vad" ||
    job.split_stage === "generating" ||
    job.state === "completed";
  const phase =
    job.state === "queued" || job.state === "running"
      ? detectionDone
        ? 1
        : 0
      : transcribed < total
        ? 2
        : job.collection_review?.state === "running" ||
            job.collection_review?.state === "applying" ||
            (!!job.collection_review && !job.analysis_running)
          ? 4
          : 3;
  return (
    <ol className="audio-organizing-steps" aria-label="処理工程">
      {labels.map((label, index) => {
        const optional =
          (index === 2 && job.processing_options?.transcription === "none") ||
          (index === 3 && !job.processing_options?.gemini) ||
          (index === 4 &&
            (!job.collection_review || job.collection_review.state === "skipped"));
        const skipped =
          optional || (job.state === "completed" && total === 0 && index > 0);
        const completed = [
          detectionDone,
          job.state === "completed",
          total > 0 && transcribed === total,
          total > 0 && named === total,
          job.collection_review?.state === "succeeded",
        ];
        const done = !skipped && completed[index];
        const active = running && index === phase && !skipped && !done;
        return (
          <li key={label} aria-current={active ? "step" : undefined}>
            {done ? (
              <Check size={14} aria-hidden="true" />
            ) : active ? (
              <LoaderCircle size={14} className="spin" aria-hidden="true" />
            ) : null}
            <span>
              {label}
              <span className="visually-hidden">
                {done ? " 完了" : active ? " 処理中" : skipped ? " 対象外" : ""}
              </span>
            </span>
            {!skipped && (
              <span className="audio-step-location">{locations[index]}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function AudioOrganizingProgress({
  organizationId,
  controller,
}: {
  organizationId: number;
  controller: ReturnType<typeof useAudioOrganizing>;
}) {
  const {
    jobs,
    pendingItems,
    detecting,
    visibility,
    setVisibility,
    sourceFailures,
    start,
    localFailures,
    retry,
    busy,
    actor,
    activeSegment,
  } = controller;
  if (visibility === "dismissed") return null;
  if (
    !jobs.length &&
    !pendingItems.length &&
    !sourceFailures.length &&
    !detecting &&
    !busy
  )
    return null;
  const expanded = visibility === "expanded";
  const entries = jobs.map((job) => ({
    job,
    running: audioJobActive(job) && !localFailures[job.id],
  }));
  const completed =
    entries.filter(({ running }) => !running).length + sourceFailures.length;
  const summary = `${completed} / ${jobs.length + pendingItems.length + sourceFailures.length} 件処理済み`;
  return (
    <section
      className={`upload-progress${expanded ? "" : " upload-progress-compact"}`}
      aria-label="AI素材整理の進捗"
    >
      {expanded ? (
        <>
          <div className="upload-progress-header">
            <div>
              <h2>AI素材整理の進捗</h2>
              <span>{summary}</span>
            </div>
            <div className="upload-progress-actions">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setVisibility("minimized")}
              >
                最小化
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setVisibility("dismissed")}
              >
                閉じる
              </Button>
            </div>
          </div>
          {detecting && <p role="status">{detecting}</p>}
          <ul>
            {pendingItems.map((item) => (
              <li key={`pending-${item.id}`}>
                <div>
                  <strong>{item.name}</strong>
                  <span>分割の準備中</span>
                </div>
              </li>
            ))}
            {sourceFailures.map(({ item, reason }) => (
              <li key={`source-${item.id}`}>
                <div>
                  <strong>{item.name}</strong>
                  <span role="alert">{reason}</span>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => start([item])}
                >
                  発話検出を再試行
                </Button>
              </li>
            ))}
            {entries.map(({ job, running }) => {
              const failure = localFailures[job.id];
              const collectionFailure = job.collection_review?.state === "failed";
              const empty =
                job.state === "completed" && (job.generated_count ?? 0) === 0;
              const failed =
                job.state === "failed" ||
                (job.failed_count ?? 0) > 0 ||
                !!failure ||
                collectionFailure;
              const hasTimeline =
                job.state === "completed" &&
                !!job.generated_count &&
                job.processing_options?.transcription !== "none";
              return (
                <li key={job.id}>
                  <div>
                    <strong>{job.source_name ?? `音声 ${job.source_id}`}</strong>
                    {empty ? (
                      <span>
                        発話区間が見つかりませんでした。素材は生成されていません。
                      </span>
                    ) : null}
                    {failed ? (
                      <span role="alert">
                        {failure ??
                          (collectionFailure
                            ? "全体補正に失敗しました。個別の処理結果は保存されています。"
                            : "一部の処理に失敗しました。")}
                      </span>
                    ) : null}
                  </div>
                  <div className="upload-progress-actions">
                    {job.output_folder_id && (
                      <Link
                        to={`/organizations/${organizationId}/drive/folder/${job.output_folder_id}`}
                      >
                        生成先を開く
                      </Link>
                    )}
                    {failed && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => retry(job)}
                      >
                        {collectionFailure ? "全体補正を再試行" : "再試行"}
                      </Button>
                    )}
                  </div>
                  <AudioSteps job={job} running={running} />
                  {hasTimeline && (
                    <AudioTranscriptionTimeline
                      organizationId={organizationId}
                      actor={actor}
                      job={job}
                      activeSegmentId={
                        activeSegment?.jobId === job.id
                          ? activeSegment.segmentId
                          : undefined
                      }
                    />
                  )}
                  {job.processing_options?.gemini && !!job.generated_count && (
                    <p className="audio-organizing-naming">
                      自動命名 {job.naming_count ?? 0} / {job.generated_count} 件
                    </p>
                  )}
                  {(job.collection_review?.state === "running" ||
                    job.collection_review?.state === "applying") && (
                    <p role="status" className="audio-organizing-naming">
                      {job.collection_review.state === "running"
                        ? "素材群全体の表記と命名を補正しています。"
                        : "素材群の補正結果を反映しています。"}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          <div>
            <h2>AI素材整理の進捗</h2>
            <span>{summary}</span>
          </div>
          <div className="upload-progress-actions">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setVisibility("expanded")}
            >
              詳細を表示
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setVisibility("dismissed")}
            >
              閉じる
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
