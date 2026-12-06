import { ChevronUp, Minus, X } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import type { AudioJob } from "./audioJobs";
import type { useAudioOrganizing } from "./useAudioOrganizing";
import "./audioOrganizing.css";

function stage(job: AudioJob, failure: string | undefined) {
  if (job.state === "queued") return "分割待ち";
  if (job.state === "running") return "音声を分割中";
  if (job.state === "failed") return "音声の分割に失敗";
  if (job.analysis_running) return "文字起こし・Gemini補正中";
  if (failure || job.failed_count) return "一部の解析に失敗";
  if (
    job.processing_options?.transcription === "browser" &&
    (job.analyzed_count ?? 0) < (job.generated_count ?? 0)
  )
    return "端末での解析待ち";
  return "完了";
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
    working,
    visibility,
    setVisibility,
    sourceFailures,
    start,
    localFailures,
    retry,
    busy,
  } = controller;
  if (!jobs.length && !sourceFailures.length && !working && !busy) return null;
  if (visibility === "closed")
    return (
      <div className="audio-organizing-launcher">
        <Button
          type="button"
          variant="secondary"
          onClick={() => setVisibility("expanded")}
        >
          AI素材整理の進捗を開く
        </Button>
      </div>
    );
  return (
    <section
      className="audio-organizing-progress upload-progress"
      aria-label="AI素材整理の進捗"
    >
      <header className="upload-progress-header">
        <h2>AI素材整理の進捗</h2>
        <div className="row-actions">
          <IconButton
            label={visibility === "expanded" ? "最小化" : "進捗を展開"}
            onClick={() =>
              setVisibility(visibility === "expanded" ? "minimized" : "expanded")
            }
          >
            {visibility === "expanded" ? (
              <Minus size={16} aria-hidden="true" />
            ) : (
              <ChevronUp size={16} aria-hidden="true" />
            )}
          </IconButton>
          <IconButton label="進捗を閉じる" onClick={() => setVisibility("closed")}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
      </header>
      {visibility === "expanded" ? (
        <>
          {working ? <p role="status">{working}</p> : null}
          <ul className="audio-organizing-jobs">
            {sourceFailures.map(({ item, reason }) => (
              <li key={`source-${item.id}`}>
                <strong>{item.name}</strong>
                <p role="alert">{reason}</p>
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
            {jobs.map((job) => {
              const failure = localFailures[job.id];
              return (
                <li key={job.id}>
                  <strong>{job.source_name ?? `音声 ${job.source_id}`}</strong>
                  <p>
                    {stage(job, failure)} · 素材 {job.generated_count ?? 0}件 · 解析済み{" "}
                    {job.analyzed_count ?? 0}件
                  </p>
                  {failure ? <p role="alert">{failure}</p> : null}
                  <div className="row-actions">
                    {job.output_folder_id && (
                      <Link
                        to={`/organizations/${organizationId}/drive/folder/${job.output_folder_id}`}
                      >
                        生成先を開く
                      </Link>
                    )}
                    {job.state === "failed" ||
                    (job.failed_count ?? 0) > 0 ||
                    failure ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => retry(job)}
                      >
                        再試行
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
