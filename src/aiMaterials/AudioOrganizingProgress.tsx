import { Check, LoaderCircle } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Button } from "../components/Button";
import { ErrorState } from "../components/ErrorState";
import { OrganizedAudioLinks } from "./OrganizedAudioLinks";
import { AudioTranscriptionTimeline } from "./AudioTranscriptionTimeline";
import {
  audioModel,
  modeLabels,
  modelLabels,
  type AudioModel,
  type BrowserCapability,
} from "./audioRunSettings";
import {
  collectionStage,
  collectionStages,
  quotaResumeLabel,
  type AudioJob,
} from "./audioJobs";
import { audioJobFailure } from "./audioJobFailure";
import { audioJobActive, type useAudioOrganizing } from "./useAudioOrganizing";
import "./audioOrganizing.css";

const labels = ["発話検出", "素材分割", "文字起こし", "自動命名", "全体補正"];

type StepState = {
  label: string;
  location: string;
  done: boolean;
  waiting: boolean;
  active: boolean;
  skipped: boolean;
};

function audioStepStates(
  job: AudioJob,
  running: boolean,
  actual?: ReturnType<typeof useAudioOrganizing>["actualModes"][number],
): StepState[] {
  if (
    job.processing_options?.naming_only &&
    job.processing_options.transcription === "none"
  )
    return [];
  const total = job.generated_count ?? 0;
  const transcribed = job.transcribed_count ?? 0;
  const transcribes = job.processing_options?.transcription !== "none";
  const named = job.naming_count ?? 0;
  const grouped = job.processing_options?.collection_pipeline === "two_stage";
  const stage = collectionStage(job);
  // 命名のみは素材を切り出さず、元ファイルの区間を決めるだけ。
  const splitLabel =
    grouped || job.processing_options?.naming_only ? "区間確定" : labels[1];
  const stepLabels = grouped
    ? [labels[0], splitLabel, labels[2], ...collectionStages]
    : [labels[0], splitLabel, ...labels.slice(2)];
  // 確かめる駅名がない録音は固有名詞補正を行わない（自動タグの選択だけを行うことはある）。工程としては終わっている。
  const noNames = job.collection_review?.station_names === "skipped";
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
    ...(grouped
      ? [noNames ? "対象なし" : "クラウド", "サーバー"]
      : ["クラウド・サーバー"]),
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
          ? 3 + stage
          : job.collection_review?.state === "running" ||
              job.collection_review?.state === "applying" ||
              (!!job.collection_review && !job.analysis_running)
            ? 4
            : 3;
  const waitingStages =
    job.quota_wait?.stages ?? (job.analysis_waiting_for_quota ? ["transcription"] : []);
  const waitingStep = (stage: string) =>
    stage === "transcription" ? 2 : stage === "naming" ? 3 : phase;
  const completed = [
    detectionDone,
    job.state === "completed",
    total > 0 && transcribed === total,
    ...(grouped
      ? collectionStages.map((_, index) => total > 0 && stage > index)
      : [total > 0 && named === total, job.collection_review?.state === "succeeded"]),
  ];
  return stepLabels.flatMap((label, index) => {
    if (index >= 2 && !transcribes) return [];
    if (index >= 3 && !job.processing_options?.gemini) return [];
    // ポリシーで無効な固有名詞補正は、工程に数えない。
    if (grouped && index === 4 && !job.processing_options?.proper_noun_correction)
      return [];
    const optional =
      index === stepLabels.length - 1 &&
      (!job.collection_review || job.collection_review.state === "skipped");
    const skipped = optional || (job.state === "completed" && total === 0 && index > 0);
    const done = !skipped && completed[index];
    const waiting =
      !done && waitingStages.some((stage) => waitingStep(stage) === index);
    const active = running && index === phase && !skipped && !done && !waiting;
    return [{ label, location: locations[index], done, waiting, active, skipped }];
  });
}

function AudioSteps({ steps }: { steps: StepState[] }) {
  return (
    <ol className="audio-organizing-steps" aria-label="処理工程">
      {steps.map(({ label, location, done, waiting, active, skipped }) => (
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
          {!skipped && <span className="audio-step-location">{location}</span>}
        </li>
      ))}
    </ol>
  );
}

// 行に出す現在の工程（幅が一定になるよう「n/m 工程名」の1行）。
function currentStep(steps: StepState[]) {
  const counted = steps.filter(({ skipped }) => !skipped);
  const index = counted.findIndex(({ done }) => !done);
  if (index < 0)
    return { label: "全工程完了", position: counted.length, count: counted.length };
  return { label: counted[index].label, position: index + 1, count: counted.length };
}
const uploadLabels: Record<string, string> = {
  failed: "アップロード失敗",
  canceled: "アップロード中止",
  conflict: "ファイル名の確認待ち",
  queued: "アップロード待ち",
};

type Tone = "running" | "waiting" | "attention" | "failed" | "done" | "idle";

// 1件分の行。高さは「名前・状態・工程・操作」の1行と、補足の1行で固定し、
// 文言が変わっても折り返さない（全文は title と詳細で確認する）。
function ProgressRow({
  name,
  status,
  tone,
  step,
  note,
  actions,
  details,
  open,
  onToggle,
}: {
  name: string;
  status: string;
  tone: Tone;
  step?: { label: string; position: number; count: number };
  note?: string;
  actions?: ReactNode;
  details?: ReactNode;
  open?: boolean;
  onToggle?: () => void;
}) {
  return (
    <li className="upload-progress-row" data-tone={tone}>
      <div className="upload-progress-line">
        <span className="upload-progress-status" data-tone={tone}>
          {status}
        </span>
        <span className="upload-progress-step" title={step?.label}>
          {step ? `${step.position}/${step.count} ${step.label}` : ""}
        </span>
        <strong className="upload-progress-name" title={name}>
          {name}
        </strong>
        <div className="upload-progress-actions">
          {actions}
          {details && onToggle ? (
            <Button
              type="button"
              variant="ghost"
              aria-expanded={open}
              aria-label={`${name}の詳細を${open ? "閉じる" : "表示"}`}
              onClick={onToggle}
            >
              {open ? "詳細を閉じる" : "詳細"}
            </Button>
          ) : null}
        </div>
      </div>
      <p className="upload-progress-note" title={note}>
        {note || "\u00a0"}
      </p>
      {open && details ? (
        <div className="upload-progress-details">{details}</div>
      ) : null}
    </li>
  );
}

export function AudioOrganizingProgress({
  organizationId,
  controller,
  capability,
  uploads,
  onDismissInactiveUploads,
  showFinished = false,
}: {
  organizationId: number;
  capability: BrowserCapability;
  uploads: { id: string; fileName: string; status: string }[];
  onDismissInactiveUploads: () => void;
  // 完了した音声を最初から表示する。結果の一覧が別に無い画面で、開くリンクを隠さないため。
  showFinished?: boolean;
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
    cancelQuotaWait,
    cancellingQuotaWait,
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
  // 開いた詳細。ポーリングで再描画されても保たれる（行の key はジョブID）。
  const [opened, setOpened] = useState<Record<number, boolean>>({});
  const [showDone, setShowDone] = useState(showFinished);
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
  // 並びは登録順（ジョブID順）で固定し、状態が変わっても入れ替えない。
  const entries = [...jobs]
    .sort((a, b) => a.id - b.id)
    .map((job) => {
      const unmanaged = unmanagedBrowserIds.includes(job.id);
      const failure = audioJobFailure(
        job,
        localFailures[job.id] ??
          (unmanaged ? "ブラウザ処理の実行状態を取得できませんでした。" : undefined),
      );
      const running = !failure && audioJobActive(job);
      const cancelled = !failure && !running && !!job.quota_wait_cancelled;
      const finished =
        !running &&
        !failure &&
        !cancelled &&
        job.state === "completed" &&
        job.browser_run_state !== "interrupted";
      return { job, failure, unmanaged, running, cancelled, finished };
    });
  const done = entries.filter(({ finished }) => finished);
  const active = entries.filter(({ finished }) => !finished);
  const completed = done.filter(({ job }) => job.browser_run_state !== "ended").length;
  const counts = {
    running: entries.filter(
      ({ running, job }) =>
        running && !(job.quota_wait || job.analysis_waiting_for_quota),
    ).length,
    quota: entries.filter(
      ({ running, job }) =>
        running && !!(job.quota_wait || job.analysis_waiting_for_quota),
    ).length,
    interrupted: entries.filter(
      ({ job, failure }) => !failure && job.browser_run_state === "interrupted",
    ).length,
    cancelled: entries.filter(({ cancelled }) => cancelled).length,
    failed:
      entries.filter(({ failure }) => !!failure).length +
      uploads.filter(({ status }) => status === "failed").length,
    preparing:
      pendingItems.length +
      uploads.filter(
        ({ status }) => !["failed", "canceled", "conflict"].includes(status),
      ).length,
  };
  const summary = `${completed} / ${total} 件完了`;
  const percent = Math.round((completed / total) * 100);
  const breakdown = [
    counts.preparing && `準備中 ${counts.preparing}`,
    counts.running && `処理中 ${counts.running}`,
    counts.quota && `利用枠待ち ${counts.quota}`,
    counts.interrupted && `中断 ${counts.interrupted}`,
    counts.cancelled && `取り消し ${counts.cancelled}`,
    counts.failed && `失敗 ${counts.failed}`,
  ].filter(Boolean);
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
  const toggle = (id: number) =>
    setOpened((before) => ({ ...before, [id]: !isOpen(id) }));
  // 1件だけのときは詳細（波形など）を最初から開く。件数が増えても開閉は変えない。
  const isOpen = (id: number) => opened[id] ?? (jobs.length === 1 && total === 1);

  const jobRow = ({
    job,
    running,
    failure,
    unmanaged,
    cancelled,
    finished,
  }: (typeof entries)[number]) => {
    const interrupted = job.browser_run_state === "interrupted";
    const ended = job.browser_run_state === "ended";
    const interruptible = interruptibleIds.includes(job.id);
    const processingHere = running && activeBrowserJobId === job.id;
    const waitingForBrowser = job.browser_run_state === "active" && !interruptible;
    const quotaWaiting = !!(job.quota_wait || job.analysis_waiting_for_quota);
    const grouped = job.processing_options?.collection_pipeline === "two_stage";
    const reviewLabel = grouped
      ? collectionStages[Math.min(collectionStage(job), 2)]
      : "全体補正";
    const folderOnly =
      job.processing_options?.naming_only &&
      job.processing_options.transcription === "none";
    const empty =
      !folderOnly && job.state === "completed" && (job.generated_count ?? 0) === 0;
    const hasTimeline =
      (job.state === "completed" &&
        !!job.generated_count &&
        job.processing_options?.transcription !== "none") ||
      (running &&
        job.processing_options?.transcription === "cloud" &&
        job.state !== "completed");
    const steps = audioStepStates(job, running, actualModes[job.id]);
    const [status, tone]: [string, Tone] = failure
      ? ["失敗", "failed"]
      : cancelled
        ? ["取り消し", "idle"]
        : interrupted
          ? ["中断中", "attention"]
          : ended
            ? ["終了", "idle"]
            : quotaWaiting
              ? ["利用枠の回復待ち", "waiting"]
              : running && job.waiting_for_submission
                ? ["ほかの音声の準備待ち", "waiting"]
                : processingHere
                  ? ["処理中", "running"]
                  : waitingForBrowser && running
                    ? ["ブラウザ処理の状態を確認中", "waiting"]
                    : running &&
                        (job.state === "queued" ||
                          (interruptible && job.state === "completed"))
                      ? ["待機中", "waiting"]
                      : running
                        ? ["処理中", "running"]
                        : ["完了", "done"];
    const reviewMessage =
      job.processing_options?.keep_names && job.collection_review?.state === "running"
        ? "素材の内容を解析しています。"
        : job.processing_options?.transcription === "none"
          ? undefined
          : job.collection_review?.state === "waiting" &&
              (job.collection_review.error_code === "retry_scheduled" ||
                job.collection_review.error_code === "provider_rpm_limit")
            ? `しばらく待ってから${reviewLabel}を自動で再試行します。`
            : job.collection_review?.state === "applying"
              ? "素材群の補正結果を反映しています。"
              : job.collection_review?.state === "running"
                ? grouped
                  ? [
                      "録音全体の文脈を参照して文章を補正し、内容を整理しています。",
                      "駅名などの固有名詞を確かめています。名前と本文は、この確認が終わってから反映します。",
                      "補正結果を反映する準備をしています。",
                    ][Math.min(collectionStage(job), 2)]
                  : job.processing_options?.naming_only
                    ? "録音全体の表記と命名を補正しています。"
                    : "素材群全体の表記と命名を補正しています。"
                : undefined;
    const quotaMessage = `AIの利用枠が上限に達したため待機しています。${
      job.quota_wait
        ? `${quotaResumeLabel(job.quota_wait.resumes_at)}ごろに`
        : "利用枠が回復すると"
    }自動で再開します。完了した工程と作成済みの素材はそのまま残ります。`;
    const naming =
      job.processing_options?.transcription !== "none" &&
      job.processing_options?.gemini &&
      !job.processing_options.keep_names &&
      !!job.generated_count
        ? `自動命名 ${job.naming_count ?? 0} / ${job.generated_count} 件`
        : undefined;
    const open = isOpen(job.id);
    // 詳細を開いている間は失敗の本文を詳細側にだけ出す。
    const note = failure
      ? open
        ? `${failure.label}に失敗しました`
        : `${failure.label}に失敗しました: ${failure.message}`
      : interrupted && !canResume(job)
        ? "現在の組織設定ではこの処理を再開できません。"
        : interrupted && needsStandard(job) && capability === "unavailable"
          ? "この環境ではブラウザ（高速）を利用できません。"
          : empty
            ? "発話区間が見つかりませんでした。素材は生成されていません。"
            : cancelled
              ? "利用枠の回復待ちを取り消しました。完了した工程と作成済みの素材はそのまま残ります。再開すると続きから処理します。"
              : quotaWaiting
                ? quotaMessage
                : running && job.waiting_for_submission
                  ? "この一括処理の音声の準備がそろうと、まとめて文字起こしを始めます。"
                  : (reviewMessage ?? naming);
    const actions = (
      <>
        {finished && !job.output_folder_id && (
          <OrganizedAudioLinks organizationId={organizationId} job={job} />
        )}
        {job.output_folder_id && (
          <Link
            to={`/organizations/${organizationId}/drive/folder/${job.output_folder_id}`}
          >
            保存先フォルダを開く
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
            <label className="field upload-progress-model">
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
                  setResumeModels((before) => ({ ...before, [job.id]: model }));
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
              void transition({ ids: [job.id], action: "end" }).catch(() => {})
            }
          >
            処理を終了
          </Button>
        )}
        {quotaWaiting && !failure && !interrupted && !ended && (
          <Button
            type="button"
            variant="ghost"
            disabled={cancellingQuotaWait}
            onClick={() => cancelQuotaWait(job)}
          >
            待機を取り消す
          </Button>
        )}
        {cancelled && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => retry(job)}
          >
            再開
          </Button>
        )}
        {failure?.retryable &&
          !interrupted &&
          !ended &&
          !unmanaged &&
          (!localFailures[job.id] || job.browser_run_state !== "active") && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => retry(job)}
            >
              {`${failure.label}を再試行`}
            </Button>
          )}
      </>
    );
    return (
      <ProgressRow
        key={job.id}
        name={job.source_name ?? `音声 ${job.source_id}`}
        status={status}
        tone={tone}
        step={failure || ended || tone === "done" ? undefined : currentStep(steps)}
        note={note}
        actions={actions}
        open={open}
        onToggle={() => toggle(job.id)}
        details={
          <>
            {failure && (
              <ErrorState
                title={`${failure.label}に失敗しました`}
                message={failure.message}
              />
            )}
            <AudioSteps steps={steps} />
            {hasTimeline && open && (
              <AudioTranscriptionTimeline
                organizationId={organizationId}
                actor={actor}
                job={job}
                activeSegmentId={
                  activeSegment?.jobId === job.id ? activeSegment.segmentId : undefined
                }
              />
            )}
            {naming && note !== naming && (
              <p className="audio-organizing-naming">{naming}</p>
            )}
          </>
        }
      />
    );
  };

  return (
    <section
      className={`upload-progress${expanded ? "" : " upload-progress-compact"}`}
      aria-label="AI素材整理の進捗"
    >
      <div className="upload-progress-header">
        <div className="upload-progress-summary">
          <h2>AI素材整理の進捗</h2>
          <span>{summary}</span>
          <span
            className="upload-progress-breakdown"
            role="status"
            title={[...breakdown, detecting].filter(Boolean).join("・")}
          >
            {[...breakdown, detecting].filter(Boolean).join("・")}
          </span>
        </div>
        <div className="upload-progress-actions">
          {expanded && resumable.length > 1 && (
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
          {!expanded && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setVisibility("expanded")}
            >
              詳細を表示
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={close}>
            閉じる
          </Button>
        </div>
        <div className="progress-bar upload-progress-bar" aria-hidden="true">
          <span style={{ width: `${percent}%` }} />
        </div>
      </div>
      {expanded && (
        <>
          {active.length + uploads.length + pendingItems.length > 0 && (
            <ul className="upload-progress-list" aria-label="処理中・要対応のファイル">
              {uploads.map((upload) => (
                <ProgressRow
                  key={`upload-${upload.id}`}
                  name={upload.fileName}
                  status={uploadLabels[upload.status] ?? "アップロード中"}
                  tone={
                    upload.status === "failed"
                      ? "failed"
                      : upload.status === "queued"
                        ? "waiting"
                        : "running"
                  }
                />
              ))}
              {pendingItems.map((item) => (
                <ProgressRow
                  key={`pending-${item.id}`}
                  name={item.name}
                  status="分割の準備中"
                  tone="waiting"
                />
              ))}
              {active.map(jobRow)}
            </ul>
          )}
          {done.length > 0 && (
            <div className="upload-progress-done">
              <Button
                type="button"
                variant="ghost"
                aria-expanded={showDone}
                onClick={() => setShowDone((value) => !value)}
              >
                {`完了 ${done.length} 件を${showDone ? "隠す" : "表示"}`}
              </Button>
              {showDone && (
                <ul className="upload-progress-list" aria-label="完了したファイル">
                  {done.map(jobRow)}
                </ul>
              )}
            </div>
          )}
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
