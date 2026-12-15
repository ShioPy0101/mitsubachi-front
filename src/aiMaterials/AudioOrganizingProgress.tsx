import { Check, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Button } from "../components/Button";
import { ErrorState } from "../components/ErrorState";
import { AudioTranscriptionTimeline } from "./AudioTranscriptionTimeline";
import {
  audioModel,
  modeLabels,
  modelLabels,
  type AudioModel,
  type BrowserCapability,
} from "./audioRunSettings";
import { quotaResumeLabel, type AudioJob } from "./audioJobs";
import { audioJobFailure } from "./audioJobFailure";
import { audioJobActive, type useAudioOrganizing } from "./useAudioOrganizing";
import "./audioOrganizing.css";

const labels = ["発話検出", "素材分割", "文字起こし", "自動命名", "全体補正"];

function AudioSteps({
  job,
  running,
  actual,
}: {
  job: AudioJob;
  running: boolean;
  actual?: ReturnType<typeof useAudioOrganizing>["actualModes"][number];
}) {
  const total = job.generated_count ?? 0;
  const transcribed = job.transcribed_count ?? 0;
  const transcribes = job.processing_options?.transcription !== "none";
  const named = job.naming_count ?? 0;
  const grouped = job.processing_options?.collection_pipeline === "two_stage";
  const syntaxDone =
    grouped && total > 0 && (job.collection_review?.syntax_count ?? 0) === total;
  const stepLabels = grouped
    ? [...labels.slice(0, 3), "構文補正", "内容整理・命名"]
    : labels;
  const locations = [
    job.processing_options?.detection === "browser_vad" ? "ブラウザ" : "サーバー",
    "サーバー",
    job.processing_options?.transcription === "browser"
      ? actual
        ? `${modeLabels[actual.mode]}・${modelLabels[actual.model]}`
        : job.processing_options.mode
          ? modeLabels[job.processing_options.mode]
          : "ブラウザ"
      : "クラウド",
    "クラウド",
    "クラウド・サーバー",
  ];
  const detectionDone =
    (job.processing_options?.detection === "browser_vad" && !job.browser_vad_pending) ||
    job.split_stage === "generating" ||
    job.state === "completed";
  const phase =
    job.state === "queued" || job.state === "running"
      ? detectionDone
        ? 1
        : 0
      : transcribed < total
        ? 2
        : grouped
          ? syntaxDone
            ? 4
            : 3
          : job.collection_review?.state === "running" ||
              job.collection_review?.state === "applying" ||
              (!!job.collection_review && !job.analysis_running)
            ? 4
            : 3;
  return (
    <ol className="audio-organizing-steps" aria-label="処理工程">
      {stepLabels.map((label, index) => {
        if (index >= 2 && !transcribes) return null;
        if (index >= 3 && !job.processing_options?.gemini) return null;
        const optional =
          index === 4 &&
          (!job.collection_review || job.collection_review.state === "skipped");
        const skipped =
          optional || (job.state === "completed" && total === 0 && index > 0);
        const completed = [
          detectionDone,
          job.state === "completed",
          total > 0 && transcribed === total,
          grouped ? syntaxDone : total > 0 && named === total,
          job.collection_review?.state === "succeeded",
        ];
        const done = !skipped && completed[index];
        const waitingStages =
          job.quota_wait?.stages ??
          (job.analysis_waiting_for_quota ? ["transcription"] : []);
        const waitingStep = (stage: string) =>
          stage === "transcription" ? 2 : stage === "naming" ? 3 : phase;
        const waiting =
          !done && waitingStages.some((stage) => waitingStep(stage) === index);
        const active = running && index === phase && !skipped && !done && !waiting;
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
                {done
                  ? " 完了"
                  : waiting
                    ? " 利用枠待ち"
                    : active
                      ? " 処理中"
                      : skipped
                        ? " 対象外"
                        : ""}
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
  capability,
  uploads,
  onDismissInactiveUploads,
}: {
  organizationId: number;
  capability: BrowserCapability;
  uploads: { id: string; fileName: string; status: string }[];
  onDismissInactiveUploads: () => void;
  controller: ReturnType<typeof useAudioOrganizing>;
}) {
  const {
    jobs,
    pendingItems,
    detecting,
    visibility,
    setVisibility,
    dismissInactive,
    localFailures,
    retry,
    busy,
    actor,
    activeSegment,
    actualModes,
    options,
    interruptibleIds,
    activeBrowserJobId,
    unmanagedBrowserIds,
    transition,
    changingRun,
  } = controller;
  const [pauseId, setPauseId] = useState<number>();
  const [resumeModels, setResumeModels] = useState<Record<number, AudioModel>>({});
  const total = jobs.length + pendingItems.length + uploads.length;
  if (total === 0) return null;

  const needsStandard = (job: AudioJob) =>
    job.processing_options?.mode === "fast" && capability !== "available";
  const canResume = (job: AudioJob) =>
    !!options &&
    audioJobFailure(job, localFailures[job.id])?.retryable !== false &&
    (!job.browser_vad_pending || options.detection === "browser_vad") &&
    (job.processing_options?.transcription === "none" ||
      (job.processing_options?.transcription === options.transcription &&
        (!job.processing_options.gemini || options.gemini)));
  const resumable = jobs.filter(
    (job) => job.browser_run_state === "interrupted" && canResume(job),
  );
  const resume = async (selected: AudioJob[]) => {
    const same = selected.filter((job) => !needsStandard(job));
    const downgraded = selected.filter(needsStandard);
    if (same.length)
      await transition({ ids: same.map(({ id }) => id), action: "resume" });
    for (const model of ["auto", "small", "medium"] as const) {
      const ids = downgraded
        .filter((job) => {
          const previous = resumeModels[job.id] ?? job.processing_options?.model;
          return model === (previous && previous !== "large" ? previous : "auto");
        })
        .map(({ id }) => id);
      if (ids.length)
        await transition({
          ids,
          action: "resume",
          replacement: { mode: "standard", model },
        });
    }
  };
  const expanded = visibility === "expanded";
  const entries = jobs.map((job) => {
    const unmanaged = unmanagedBrowserIds.includes(job.id);
    const failure = audioJobFailure(
      job,
      localFailures[job.id] ??
        (unmanaged ? "ブラウザ処理の実行状態を取得できませんでした。" : undefined),
    );
    return { job, failure, unmanaged, running: !failure && audioJobActive(job) };
  });
  const completed = entries.filter(
    ({ job, running, failure }) =>
      !running &&
      job.state === "completed" &&
      job.browser_run_state !== "interrupted" &&
      job.browser_run_state !== "ended" &&
      !failure,
  ).length;
  const summary = `${completed} / ${total} 件完了`;
  // 完了・失敗を片付け、処理中が残る場合は1行に畳む。残らなければパネルごと消え、
  // 次に処理が始まったときは最初の表示に戻す。
  const close = () => {
    const remains =
      entries.some(({ running }) => running) ||
      pendingItems.length > 0 ||
      uploads.some(
        ({ status }) => !["failed", "canceled", "conflict"].includes(status),
      );
    dismissInactive();
    onDismissInactiveUploads();
    setVisibility(remains ? "minimized" : "auto");
  };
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
              {resumable.length > 1 && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={changingRun || capability === "checking"}
                  onClick={() => void resume(resumable).catch(() => {})}
                >
                  {resumable.some(needsStandard)
                    ? "未完了を一括再開（必要に応じ標準）"
                    : "未完了を一括再開"}
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={close}>
                閉じる
              </Button>
            </div>
          </div>
          {detecting && <p role="status">{detecting}</p>}
          <ul>
            {uploads.map((upload) => (
              <li key={`upload-${upload.id}`}>
                <div>
                  <strong>{upload.fileName}</strong>
                  <span>
                    {upload.status === "failed"
                      ? "アップロード失敗"
                      : upload.status === "canceled"
                        ? "アップロード中止"
                        : upload.status === "conflict"
                          ? "ファイル名の確認待ち"
                          : upload.status === "queued"
                            ? "アップロード待ち"
                            : "アップロード中"}
                  </span>
                </div>
              </li>
            ))}
            {pendingItems.map((item) => (
              <li key={`pending-${item.id}`}>
                <div>
                  <strong>{item.name}</strong>
                  <span>分割の準備中</span>
                </div>
              </li>
            ))}
            {entries.map(({ job, running, failure, unmanaged }) => {
              const interrupted = job.browser_run_state === "interrupted";
              const ended = job.browser_run_state === "ended";
              const interruptible = interruptibleIds.includes(job.id);
              const processingHere = running && activeBrowserJobId === job.id;
              const waitingForBrowser =
                job.browser_run_state === "active" && !interruptible;
              const grouped =
                job.processing_options?.collection_pipeline === "two_stage";
              const reviewLabel = grouped
                ? (job.collection_review?.syntax_count ?? 0) <
                  (job.generated_count ?? 0)
                  ? "構文補正"
                  : "内容整理・命名"
                : "全体補正";
              const empty =
                job.state === "completed" && (job.generated_count ?? 0) === 0;
              const hasTimeline =
                (job.state === "completed" &&
                  !!job.generated_count &&
                  job.processing_options?.transcription !== "none") ||
                (running &&
                  job.processing_options?.transcription === "cloud" &&
                  job.state !== "completed");
              return (
                <li key={job.id}>
                  <div>
                    <strong>{job.source_name ?? `音声 ${job.source_id}`}</strong>
                    {failure ? (
                      <span>失敗</span>
                    ) : interrupted ? (
                      <span>中断中</span>
                    ) : ended ? (
                      <span>終了</span>
                    ) : job.quota_wait || job.analysis_waiting_for_quota ? (
                      <span role="status">利用枠の回復待ち</span>
                    ) : processingHere ? (
                      <span>処理中</span>
                    ) : waitingForBrowser && running ? (
                      <span>ブラウザ処理の状態を確認中</span>
                    ) : running &&
                      (job.state === "queued" ||
                        (interruptible && job.state === "completed")) ? (
                      <span>待機中</span>
                    ) : running ? (
                      <span>処理中</span>
                    ) : null}
                    {interrupted && !canResume(job) && (
                      <span>現在の組織設定ではこの処理を再開できません。</span>
                    )}
                    {interrupted &&
                      canResume(job) &&
                      needsStandard(job) &&
                      capability === "unavailable" && (
                        <span>この環境ではブラウザ（高速）を利用できません。</span>
                      )}
                    {empty ? (
                      <span>
                        発話区間が見つかりませんでした。素材は生成されていません。
                      </span>
                    ) : null}
                  </div>
                  {failure && (
                    <ErrorState
                      title={`${failure.label}に失敗しました`}
                      message={failure.message}
                    />
                  )}
                  <div className="upload-progress-actions">
                    {job.output_folder_id && (
                      <Link
                        to={`/organizations/${organizationId}/drive/folder/${job.output_folder_id}`}
                      >
                        生成先を開く
                      </Link>
                    )}
                    {interruptible && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={changingRun}
                        onClick={() => setPauseId(job.id)}
                      >
                        中断
                      </Button>
                    )}
                    {interrupted &&
                      canResume(job) &&
                      needsStandard(job) &&
                      capability === "unavailable" && (
                        <label className="field">
                          <span>再開時のモデル</span>
                          <select
                            value={
                              resumeModels[job.id] ??
                              (job.processing_options?.model === "large"
                                ? "auto"
                                : (job.processing_options?.model ?? "auto"))
                            }
                            onChange={(event) => {
                              const model = audioModel.parse(event.target.value);
                              setResumeModels((before) => ({
                                ...before,
                                [job.id]: model,
                              }));
                            }}
                          >
                            <option value="auto">自動</option>
                            <option value="small">小</option>
                            <option value="medium">中</option>
                          </select>
                        </label>
                      )}
                    {interrupted && canResume(job) && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={changingRun || capability === "checking"}
                        onClick={() => void resume([job]).catch(() => {})}
                      >
                        {needsStandard(job) ? "ブラウザ（標準）で再開" : "処理を再開"}
                      </Button>
                    )}
                    {interrupted && (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={changingRun}
                        onClick={() =>
                          void transition({ ids: [job.id], action: "end" }).catch(
                            () => {},
                          )
                        }
                      >
                        処理を終了
                      </Button>
                    )}
                    {failure?.retryable &&
                      !interrupted &&
                      !ended &&
                      !unmanaged &&
                      (!localFailures[job.id] ||
                        job.browser_run_state !== "active") && (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => retry(job)}
                        >
                          {`${failure.label}を再試行`}
                        </Button>
                      )}
                  </div>
                  <AudioSteps
                    job={job}
                    running={running}
                    actual={actualModes[job.id]}
                  />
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
                  {job.processing_options?.transcription !== "none" &&
                    job.processing_options?.gemini &&
                    !!job.generated_count && (
                      <p className="audio-organizing-naming">
                        自動命名 {job.naming_count ?? 0} / {job.generated_count} 件
                      </p>
                    )}
                  {!failure && (job.quota_wait || job.analysis_waiting_for_quota) && (
                    <p role="status" className="audio-organizing-naming">
                      AIの利用枠が上限に達したため待機しています。
                      {job.quota_wait
                        ? `${quotaResumeLabel(job.quota_wait.resumes_at)}ごろに`
                        : "利用枠が回復すると"}
                      自動で再開します。完了した工程と作成済みの素材はそのまま残ります。
                    </p>
                  )}
                  {!failure &&
                    job.processing_options?.transcription !== "none" &&
                    job.collection_review?.state === "waiting" &&
                    (job.collection_review.error_code === "retry_scheduled" ||
                      job.collection_review.error_code === "provider_rpm_limit") && (
                      <p role="status" className="audio-organizing-naming">
                        しばらく待ってから{reviewLabel}を自動で再試行します。
                      </p>
                    )}
                  {!failure &&
                    job.processing_options?.transcription !== "none" &&
                    (job.collection_review?.state === "running" ||
                      job.collection_review?.state === "applying") && (
                      <p role="status" className="audio-organizing-naming">
                        {job.collection_review.state === "applying"
                          ? "素材群の補正結果を反映しています。"
                          : job.processing_options?.collection_pipeline === "two_stage"
                            ? (job.collection_review.syntax_count ?? 0) <
                              (job.generated_count ?? 0)
                              ? "素材群全体の文脈を参照して構文を補正しています。"
                              : "素材群の内容を整理し、フォルダと素材を命名しています。"
                            : "素材群全体の表記と命名を補正しています。"}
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
            <Button type="button" variant="ghost" onClick={close}>
              閉じる
            </Button>
          </div>
        </>
      )}
      <ConfirmDialog
        open={pauseId !== undefined}
        title="ブラウザ処理を中断"
        message="この音声のブラウザ処理を中断します。保存済みの結果は保持されます。"
        confirmLabel="この音声を中断"
        loading={changingRun}
        onClose={() => setPauseId(undefined)}
        onConfirm={() => {
          if (pauseId === undefined) return;
          void transition({ ids: [pauseId], action: "pause" }).then(
            () => setPauseId(undefined),
            () => setPauseId(undefined),
          );
        }}
      />
    </section>
  );
}
