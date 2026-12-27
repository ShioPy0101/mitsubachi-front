import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/errors";
import type { DriveItem } from "../api/schemas";
import { useToast } from "../components/ToastProvider";
import { driveKeys } from "../drive/api";
import {
  completeBrowserVad,
  fetchAudioJobs,
  queueAudioJobs,
  cancelAudioQuotaWait,
  retryAudioCollection,
  retryAudioTranscription,
  retryAudioSplit,
  transitionBrowserRun,
  type AudioRunRequest,
  type AudioJob,
  type AudioOrganizingOptions,
} from "./audioJobs";
import type { ProcessingMode } from "./audioPreferences";
import { startAudioSubmission } from "./audioSubmissions";
import {
  driveAudioAnalysesKey,
  fetchDriveAudioAnalyses,
  requestDriveAudioAnalysis,
} from "./driveAudioAnalysisApi";
import {
  folderModeFor,
  type AudioMode,
  type AudioModel,
  type AudioRunSettings,
} from "./audioRunSettings";
import {
  BrowserTranscriptionError,
  BrowserTranscriptionSession,
  traceBrowserTranscription,
  transcribeInBrowser,
  type BrowserRunFailure,
  type BrowserTranscriptionAttempt,
} from "./browserTranscription";
import { audioWaveformKey } from "./audioWaveform";
import { fallbackAudioLimits, formatAudioBytes } from "./audioLimits";
import { fileSha256 } from "./sourceRange";
import { stageDriveItem, type StagedFile } from "./sourceStaging";
import { detectBrowserSpeech, type VadLimits } from "./browserVad";
import { audioJobFailure, canRetryAudioError } from "./audioJobFailure";
import {
  readDismissedAudioFailures,
  writeDismissedAudioFailures,
} from "./dismissedAudioFailures";

// サーバーが失敗を確定したジョブ。ブラウザ側だけの失敗は通信回復で取り消されることがある。
const confirmedFailure = (job: AudioJob) =>
  !!audioJobFailure(job) && !audioJobActive(job);

// 人が止めたジョブ（ブラウザ処理の中断、利用枠待ちの取り消し）。再開できるので、
// 閉じるまで進捗に残し、再読み込み後も表示する。
const heldByPerson = (job: AudioJob) =>
  job.browser_run_state === "interrupted" || !!job.quota_wait_cancelled;

export const audioJobActive = (job: AudioJob) =>
  job.state !== "failed" &&
  job.browser_run_state !== "interrupted" &&
  job.browser_run_state !== "ended" &&
  (job.state === "queued" ||
    job.state === "running" ||
    (job.processing_options?.transcription !== "none" && !!job.analysis_running) ||
    browserPending(job) ||
    collectionPending(job));

function collectionPending(job: AudioJob) {
  if (job.processing_options?.transcription === "none") return false;
  const state = job.collection_review?.state;
  return (
    state === "running" ||
    state === "applying" ||
    (state === "waiting" && job.state === "completed" && !(job.failed_count ?? 0))
  );
}

function uniqueJobs(jobs: AudioJob[]) {
  return [...new Map(jobs.map((job) => [job.id, job])).values()];
}

function browserPending(job: AudioJob) {
  return (
    job.state === "completed" &&
    job.processing_options?.transcription === "browser" &&
    (job.generated_count ?? 0) > (job.transcribed_count ?? job.analyzed_count ?? 0)
  );
}

function browserPhase(job: AudioJob): "vad" | "transcription" | undefined {
  if (job.state === "queued" && job.browser_vad_pending) return "vad";
  if (browserPending(job)) return "transcription";
}

const browserRequestTimeout = 30_000;
// 音声取得・デコードと、最大3回の推論試行を含めた1区間の上限。
const browserPhaseTimeout = 17 * 60_000;
// 発話検出は元音声の取得と全体の読み込みを含み、時間は長さに比例する（6時間の録音を見込む）。
const vadPhaseTimeout = 50 * 60_000;

class BrowserStepTimeout extends Error {}

async function browserStep<T>(
  parent: AbortSignal,
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  parent.throwIfAborted();
  const abort = new AbortController();
  const cancel = () => abort.abort(parent.reason);
  parent.addEventListener("abort", cancel, { once: true });
  const timeout = window.setTimeout(
    () =>
      abort.abort(new BrowserStepTimeout("端末の処理が時間内に完了しませんでした。")),
    timeoutMs,
  );
  try {
    const canceled = new Promise<never>((_, reject) =>
      abort.signal.addEventListener(
        "abort",
        () => {
          const reason: unknown = abort.signal.reason;
          reject(
            reason instanceof Error
              ? reason
              : new DOMException("Canceled", "AbortError"),
          );
        },
        { once: true },
      ),
    );
    return await Promise.race([canceled, run(abort.signal)]);
  } finally {
    window.clearTimeout(timeout);
    parent.removeEventListener("abort", cancel);
  }
}

// 画面ごとに進捗を分ける。ドライブの鍵は一括処理の鍵の先頭なので、無効化は両方に届く。
function organizingKey(
  org: number | null,
  actor: number | undefined,
  mode: ProcessingMode,
) {
  const key = ["audio-organizing", org, actor];
  return mode === "drive" ? key : [...key, mode];
}

export function useAudioOrganizing(
  org: number | null,
  actor: number | undefined,
  options: AudioOrganizingOptions | null | undefined,
  limits: VadLimits = fallbackAudioLimits,
  processingMode: ProcessingMode = "drive",
) {
  const client = useQueryClient();
  const toast = useToast();
  const [visibility, setVisibility] = useState<"auto" | "expanded" | "minimized">(
    "auto",
  );
  const [activeSegment, setActiveSegment] = useState<{
    jobId: number;
    segmentId: number;
  }>();
  const [detecting, setDetecting] = useState<string>();
  const [pendingSources, setPendingSources] = useState<{
    org: number;
    items: DriveItem[];
  }>();
  const starting = useRef(new Set<number>());
  const submissions = useRef<Promise<unknown>>(Promise.resolve());
  const scope = useRef<AbortController | null>(null);
  const attempted = useRef(new Map<number, "vad" | "transcription">());
  const refreshed = useRef(new Map<number, string>());
  const browserBusy = useRef(false);
  const leases = useRef(new Map<number, string>());
  const [ownedBrowserJobs, setOwnedBrowserJobs] = useState(() => new Set<number>());
  const setBrowserLease = useCallback((id: number, token?: string) => {
    if (!token && !leases.current.has(id)) return;
    if (token) leases.current.set(id, token);
    else leases.current.delete(id);
    setOwnedBrowserJobs(new Set(leases.current.keys()));
  }, []);
  const pausing = useRef(new Set<number>());
  const activeRun = useRef<{ jobId: number; abort: AbortController }>();
  const session = useRef<BrowserTranscriptionSession>();
  const [actualModes, setActualModes] = useState<
    Record<
      number,
      {
        mode: AudioMode;
        model: AudioModel;
      }
    >
  >({});
  const [localFailures, setLocalFailures] = useState<Record<number, string>>({});
  const [progressJobs, setProgressJobs] = useState<{
    org: number | null;
    actor: number | undefined;
    snapshot: AudioJob[] | undefined;
    ids: Set<number>;
    hiddenInterruptedIds: Set<number>;
  }>({
    org,
    actor,
    snapshot: undefined,
    ids: new Set(),
    hiddenInterruptedIds: new Set(),
  });
  const [dismissedFailures, setDismissedFailures] = useState(() => ({
    org,
    actor,
    ids: readDismissedAudioFailures(org, actor),
  }));
  const dismissedScope =
    dismissedFailures.org === org && dismissedFailures.actor === actor;
  const dismissed = dismissedScope
    ? dismissedFailures.ids
    : readDismissedAudioFailures(org, actor);
  useEffect(() => {
    writeDismissedAudioFailures(
      dismissedFailures.org,
      dismissedFailures.actor,
      dismissedFailures.ids,
    );
  }, [dismissedFailures]);
  const key = organizingKey(org, actor, processingMode);
  useEffect(() => {
    const abort = new AbortController();
    scope.current = abort;
    attempted.current.clear();
    starting.current.clear();
    submissions.current = Promise.resolve();
    refreshed.current.clear();
    browserBusy.current = false;
    leases.current.clear();
    pausing.current.clear();
    activeRun.current = undefined;
    return () => {
      abort.abort();
      activeRun.current?.abort.abort();
      session.current?.dispose();
      session.current = undefined;
    };
  }, [org, actor]);

  const jobs = useQuery({
    queryKey: key,
    enabled: org !== null && !!options,
    queryFn: async ({ signal }) =>
      uniqueJobs(
        (
          await browserStep(signal, browserRequestTimeout, (requestSignal) =>
            fetchAudioJobs(org!, undefined, requestSignal, processingMode),
          )
        ).filter((job) => !!job.processing_options),
      ),
    refetchInterval: (query) =>
      query.state.data?.some(
        (job) =>
          job.browser_run_state === "active" ||
          (audioJobActive(job) &&
            !localFailures[job.id] &&
            !(browserPhase(job) && job.browser_run_state == null)),
      )
        ? 2000
        : false,
  });
  const sameScope = progressJobs.org === org && progressJobs.actor === actor;
  if (!sameScope) {
    setOwnedBrowserJobs(new Set());
    setActiveSegment(undefined);
    setDetecting(undefined);
    setLocalFailures({});
    setActualModes({});
  }
  if (!dismissedScope) setDismissedFailures({ org, actor, ids: dismissed });
  if (!sameScope || progressJobs.snapshot !== jobs.data) {
    // 閉じた後に再試行されたジョブは、次に失敗したときに改めて表示する。
    const retried = (jobs.data ?? []).filter(
      (job) => dismissed.has(job.id) && !confirmedFailure(job),
    );
    const stillDismissed = new Set(dismissed);
    for (const { id } of retried) stillDismissed.delete(id);
    if (retried.length) setDismissedFailures({ org, actor, ids: stillDismissed });
    if (sameScope) {
      const finished = (jobs.data ?? []).filter(
        (job) =>
          localFailures[job.id] &&
          job.state !== "failed" &&
          job.browser_run_state == null &&
          !browserPhase(job),
      );
      // 最後の保存後に通信が切れた場合は、サーバーが確認した処理状態を優先する。
      if (finished.length) {
        const remaining = { ...localFailures };
        for (const { id } of finished) delete remaining[id];
        setLocalFailures(remaining);
      }
    }
    // 履歴を取得しても、進行中に追跡し始めたジョブだけを完了後まで表示する。
    const ids = (jobs.data ?? [])
      .filter(
        (job) =>
          (sameScope && progressJobs.ids.has(job.id)) ||
          (audioJobActive(job) && !audioJobFailure(job, localFailures[job.id])) ||
          ((heldByPerson(job) || audioJobFailure(job, localFailures[job.id])) &&
            !(confirmedFailure(job) && stillDismissed.has(job.id)) &&
            (!sameScope || !progressJobs.hiddenInterruptedIds.has(job.id))),
      )
      .map(({ id }) => id);
    setProgressJobs({
      org,
      actor,
      snapshot: jobs.data,
      ids: new Set(ids),
      hiddenInterruptedIds: new Set(
        (jobs.data ?? [])
          .filter(
            (job) =>
              sameScope &&
              (heldByPerson(job) || audioJobFailure(job, localFailures[job.id])) &&
              progressJobs.hiddenInterruptedIds.has(job.id),
          )
          .map(({ id }) => id),
      ),
    });
  }
  const visibleJobs = (jobs.data ?? []).filter(({ id }) => progressJobs.ids.has(id));
  if (
    visibility === "auto" &&
    visibleJobs.some(
      (job) =>
        audioJobFailure(job, localFailures[job.id]) ||
        (job.processing_options?.transcription === "cloud" && audioJobActive(job)),
    )
  ) {
    setVisibility("expanded");
  }
  const unmanagedBrowserIds = visibleJobs
    .filter((job) => job.browser_run_state == null && browserPhase(job))
    .map(({ id }) => id);
  const dismissInactive = () => {
    const failed = visibleJobs.filter(confirmedFailure);
    if (failed.length)
      setDismissedFailures({
        org,
        actor,
        ids: new Set([...dismissed, ...failed.map(({ id }) => id)]),
      });
    setProgressJobs({
      ...progressJobs,
      ids: new Set(
        visibleJobs
          .filter(
            (job) =>
              audioJobActive(job) && !audioJobFailure(job, localFailures[job.id]),
          )
          .map(({ id }) => id),
      ),
      hiddenInterruptedIds: new Set([
        ...progressJobs.hiddenInterruptedIds,
        ...visibleJobs
          .filter(
            (job) => heldByPerson(job) || audioJobFailure(job, localFailures[job.id]),
          )
          .map(({ id }) => id),
      ]),
    });
  };
  const pendingItems =
    pendingSources?.org === org
      ? (pendingSources?.items ?? []).filter(
          (item) => !visibleJobs.some(({ source_id }) => source_id === item.id),
        )
      : [];
  // 進捗を開き直したときに表示するジョブ。閉じた確定済みの失敗は含めない。
  const reopenable = useCallback(
    (job: AudioJob) =>
      audioJobActive(job) ||
      heldByPerson(job) ||
      (!!audioJobFailure(job, localFailures[job.id]) &&
        !(confirmedFailure(job) && dismissed.has(job.id))),
    [localFailures, dismissed],
  );
  // 開き直しても表示するジョブが無いなら、進捗を表示するボタンは出さない。
  const hasHiddenProgress = (jobs.data ?? []).some(
    (job) => !progressJobs.ids.has(job.id) && reopenable(job),
  );
  const beginProgress = useCallback(() => {
    setVisibility("expanded");
    setProgressJobs({
      org,
      actor,
      snapshot: jobs.data,
      hiddenInterruptedIds: new Set(),
      ids: new Set((jobs.data ?? []).filter(reopenable).map(({ id }) => id)),
    });
  }, [org, actor, jobs.data, reopenable]);

  const start = useMutation({
    mutationFn: async ({
      items,
      signal,
      run,
      destination,
      submissionId,
    }: {
      submissionId?: string;
      run?: AudioRunSettings;
      destination: number | null;
      items: DriveItem[];
      signal: AbortSignal;
    }) => {
      if (!org || !options) return;
      signal.throwIfAborted();
      const submit = async () => {
        signal.throwIfAborted();
        const lease =
          run &&
          (options.detection === "browser_vad" ||
            run.mode === "standard" ||
            run.mode === "fast")
            ? crypto.randomUUID()
            : undefined;
        const namingOnly = run?.output === "rename";
        const request: AudioRunRequest | undefined = run && {
          scope: run.scope,
          mode: run.mode,
          model: run.model,
          routing: false,
          folder_mode: folderModeFor(run),
          ...(namingOnly ? { naming_only: true as const } : {}),
          ...(run.scope === "full" && run.rename !== true
            ? { keep_names: true as const }
            : {}),
        };
        const submission = submissionId ?? crypto.randomUUID();
        const ids = items.map(({ id }) => id);
        const submitted = await browserStep(
          signal,
          browserRequestTimeout,
          (requestSignal) =>
            processingMode === "batch" && request
              ? startAudioSubmission(
                  org,
                  { ids, submission, settings: request, browserLease: lease },
                  requestSignal,
                )
              : queueAudioJobs(
                  org,
                  ids,
                  destination,
                  submission,
                  undefined,
                  true,
                  request,
                  lease,
                  false,
                  requestSignal,
                ),
        ).catch(async (error: unknown) => {
          signal.throwIfAborted();
          if (error instanceof ApiError) throw error;
          // サーバーが登録した後に応答だけを失った場合は、同じ送信IDで登録済みのジョブを確認する。
          const registered = await browserStep(
            signal,
            browserRequestTimeout,
            (requestSignal) =>
              fetchAudioJobs(org, submission, requestSignal, processingMode),
          ).catch(() => []);
          if (!registered.length) throw error;
          return registered;
        });
        signal.throwIfAborted();
        if (lease)
          for (const job of submitted) {
            if (job.browser_run_state === "active") setBrowserLease(job.id, lease);
          }
        setProgressJobs((previous) => ({
          ...previous,
          ids: new Set([...previous.ids, ...submitted.map(({ id }) => id)]),
        }));
        client.setQueryData<AudioJob[]>(key, (previous = []) =>
          uniqueJobs([
            ...previous.filter((job) => !submitted.some(({ id }) => id === job.id)),
            ...submitted,
          ]),
        );
        void client.invalidateQueries({ queryKey: key });
      };
      // 並行するアップロードの登録結果を順に反映する。
      const next = submissions.current.then(submit, submit);
      submissions.current = next;
      try {
        await next;
      } finally {
        if (!signal.aborted) {
          for (const { id } of items) starting.current.delete(id);
          setPendingSources((previous) =>
            previous?.org === org
              ? {
                  org,
                  items: previous.items.filter(
                    ({ id }) => !items.some((item) => item.id === id),
                  ),
                }
              : previous,
          );
        }
      }
    },
    onError: (error) => {
      if (error.name !== "AbortError")
        toast.show({ tone: "danger", message: error.message });
    },
  });

  const submit = start.mutateAsync;
  const begin = useCallback(
    async (
      items: DriveItem[],
      show: boolean,
      run?: AudioRunSettings,
      destination: number | null = null,
      submissionId?: string,
    ) => {
      const signal = scope.current?.signal;
      if (org === null || !options || !signal || signal.aborted) return false;
      const next = items.filter(({ id }) => !starting.current.has(id));
      if (!next.length) return false;
      for (const { id } of next) starting.current.add(id);
      setPendingSources((previous) => ({
        org,
        items: [...(previous?.org === org ? previous.items : []), ...next],
      }));
      if (show) beginProgress();
      // 失敗は start の onError で知らせる。
      return submit({ items: next, signal, run, destination, submissionId }).then(
        () => true,
        () => false,
      );
    },
    [org, options, beginProgress, submit],
  );
  const startOrganizing = useCallback(
    (
      items: DriveItem[],
      show = true,
      run?: AudioRunSettings,
      destination: number | null = null,
    ) => void begin(items, show, run, destination),
    [begin],
  );
  // 選んだ音声すべてを1回の一括処理として始める。応答を失って送り直すときは、同じ submissionId を渡す。
  const startSubmission = useCallback(
    (items: DriveItem[], run: AudioRunSettings, submissionId: string) =>
      begin(items, true, run, null, submissionId),
    [begin],
  );

  const pauseBrowser = useCallback(
    async (
      organization: number,
      id: number,
      token: string,
      reason?: string,
      failure?: BrowserRunFailure,
    ) => {
      const signal = scope.current?.signal;
      if (!signal || signal.aborted || leases.current.get(id) !== token) return;
      // 中断要求が届かなくても、稼働していない実行権を更新し続けない。
      pausing.current.add(id);
      setBrowserLease(id);
      if (activeRun.current?.jobId === id) activeRun.current.abort.abort();
      if (reason) setLocalFailures((previous) => ({ ...previous, [id]: reason }));
      const key = organizingKey(organization, actor, processingMode);
      try {
        const updated = await browserStep(
          signal,
          browserRequestTimeout,
          (requestSignal) =>
            transitionBrowserRun(
              organization,
              id,
              "pause",
              token,
              undefined,
              requestSignal,
              failure,
            ),
        );
        await client.cancelQueries({ queryKey: key, exact: true });
        if (!signal.aborted)
          client.setQueryData<AudioJob[]>(key, (previous) =>
            previous?.map((job) => (job.id === id ? updated : job)),
          );
      } catch {
        if (!signal.aborted)
          setLocalFailures((previous) => ({
            ...previous,
            [id]: reason
              ? `${reason} 中断状態をサーバーで確認しています。`
              : "中断をサーバーに通知できませんでした。実行権の失効を待っています。",
          }));
      } finally {
        if (!signal.aborted) {
          pausing.current.delete(id);
          void client.invalidateQueries({ queryKey: key });
        }
      }
    },
    [actor, client, processingMode, setBrowserLease],
  );

  const runVad = async (organization: number, job: AudioJob, signal: AbortSignal) => {
    signal.throwIfAborted();
    setDetecting(`${job.source_name ?? "元音声"}の発話区間を検出中`);
    const { result, waveform } = await browserStep(
      signal,
      vadPhaseTimeout,
      (stepSignal) =>
        detectBrowserSpeech(
          organization,
          { itemId: job.source_id },
          stepSignal,
          (message) => {
            traceBrowserTranscription("vad_phase", {
              fileId: job.source_id,
              jobId: job.id,
              phase: "vad",
              step: message,
            });
            setDetecting(message);
          },
          { ...limits, ...job.split_limits },
        ),
    );
    await browserStep(signal, browserRequestTimeout, (stepSignal) =>
      completeBrowserVad(
        organization,
        job.id,
        result,
        leases.current.get(job.id),
        stepSignal,
      ),
    );
    signal.throwIfAborted();
    client.setQueryData(audioWaveformKey(organization, job.id, actor), waveform);
  };

  const runBrowser = async (
    organization: number,
    job: AudioJob,
    signal: AbortSignal,
  ) => {
    const analysisKey = driveAudioAnalysesKey(organization, job.id, actor);
    const segments = await browserStep(signal, browserRequestTimeout, (stepSignal) =>
      fetchDriveAudioAnalyses(organization, job.id, stepSignal),
    ).catch((error: unknown) => {
      signal.throwIfAborted();
      throw new BrowserTranscriptionError(
        error instanceof Error ? error.message : "分割済み区間を取得できませんでした。",
        {
          stage: "segments",
          code: error instanceof BrowserStepTimeout ? "deadline" : "request_failed",
        },
      );
    });
    client.setQueryData(analysisKey, segments);
    if (!segments.available.browser_transcription)
      throw new BrowserTranscriptionError(
        "現在の組織設定ではブラウザで文字起こしできません。",
        { stage: "segments", code: "request_failed" },
      );
    if (
      segments.data.length !== job.generated_count &&
      job.generated_count !== undefined
    )
      throw new BrowserTranscriptionError(
        "分割済みの素材をすべて取得できなかったため、文字起こしを中断しました。",
        { stage: "segments", code: "incomplete_segments" },
      );
    signal.throwIfAborted();
    session.current ??= new BrowserTranscriptionSession();
    // 命名のみの区間は元ファイルの範囲。元ファイルを端末に一度だけ保存して、範囲ごとに読む。
    let source: (StagedFile & { sha256: string }) | undefined;
    try {
      for (const [
        index,
        { id, drive_item_id, start_ms, end_ms, analysis },
      ] of segments.data.entries()) {
        if (analysis?.transcription_state === "succeeded") continue;
        if (job.processing_options?.naming_only && !source) {
          source = await stageSource(organization, drive_item_id, signal);
        }
        signal.throwIfAborted();
        setActiveSegment({ jobId: job.id, segmentId: id });
        const diagnostics = {
          jobId: job.id,
          fileId: drive_item_id,
          segmentNumber: index + 1,
        };
        let attempt: BrowserTranscriptionAttempt | undefined;
        let saving = false;
        try {
          const output = await browserStep(signal, browserPhaseTimeout, (stepSignal) =>
            transcribeInBrowser(
              organization,
              drive_item_id,
              "ja",
              stepSignal,
              undefined,
              {
                ...diagnostics,
                mode: job.processing_options?.mode,
                model: job.processing_options?.model,
                session: session.current,
                range: source && {
                  file: source.file,
                  sha256: source.sha256,
                  startMs: start_ms,
                  endMs: end_ms,
                },
                onAttempt: (method) => {
                  attempt = method;
                  setActualModes((previous) => ({
                    ...previous,
                    [job.id]: {
                      mode: method.startsWith("wasm") ? "standard" : "fast",
                      model:
                        method === "webgpu-turbo"
                          ? "large"
                          : method.endsWith("tiny")
                            ? "small"
                            : "medium",
                    },
                  }));
                },
              },
            ),
          );
          saving = true;
          traceBrowserTranscription("saving", { ...diagnostics, attempt });
          const saved = await browserStep(signal, browserRequestTimeout, (stepSignal) =>
            requestDriveAudioAnalysis(
              organization,
              job.id,
              {
                ...output,
                segment_id: id,
                operation: "browser_transcription",
                ...(leases.current.has(job.id)
                  ? { browser_lease: leases.current.get(job.id) }
                  : {}),
              },
              stepSignal,
            ),
          );
          signal.throwIfAborted();
          if (saved.transcription_state !== "succeeded")
            throw new Error("サーバーで文字起こし結果の保存を確認できませんでした。");
          client.setQueryData<typeof segments>(
            analysisKey,
            (current) =>
              current && {
                ...current,
                data: current.data.map((segment) =>
                  segment.id === id ? { ...segment, analysis: saved } : segment,
                ),
              },
          );
          traceBrowserTranscription("saved", { ...diagnostics, attempt });
          setActiveSegment(undefined);
        } catch (error) {
          signal.throwIfAborted();
          const failure: BrowserRunFailure =
            error instanceof BrowserTranscriptionError
              ? error.failure
              : {
                  stage: saving ? "save" : "inference",
                  code:
                    error instanceof BrowserStepTimeout
                      ? "deadline"
                      : saving
                        ? "request_failed"
                        : "inference_error",
                  attempt,
                };
          traceBrowserTranscription("segment_failed", {
            ...diagnostics,
            attempt: failure.attempt,
            phase: failure.stage,
            code: failure.code,
          });
          throw new BrowserTranscriptionError(
            error instanceof Error ? error.message : "端末の文字起こしに失敗しました。",
            { ...failure, segment_id: id },
          );
        }
      }
    } finally {
      // 一時保存した元ファイルの削除完了は、結果の保存条件にしない。
      source?.remove();
    }
  };

  const stageSource = async (
    organization: number,
    itemId: number,
    signal: AbortSignal,
  ) => {
    const staged = await stageDriveItem(
      organization,
      itemId,
      signal,
      limits.max_source_bytes,
      `音声素材は${formatAudioBytes(limits.max_source_bytes)}までです。`,
      () =>
        new BrowserTranscriptionError("元の音声の取得が進行しませんでした。", {
          stage: "audio",
          code: "no_progress",
        }),
    ).catch((error: unknown) => {
      signal.throwIfAborted();
      if (error instanceof BrowserTranscriptionError) throw error;
      throw new BrowserTranscriptionError(
        error instanceof Error ? error.message : "元の音声を読み込めませんでした。",
        { stage: "audio", code: "audio_error" },
      );
    });
    try {
      return { ...staged, sha256: await fileSha256(staged.file, signal) };
    } catch (error) {
      staged.remove();
      throw error;
    }
  };

  const advance = useMutation({
    mutationFn: async ({
      organization,
      job,
      phase,
      signal,
    }: {
      organization: number;
      job: AudioJob;
      phase: "vad" | "transcription";
      signal: AbortSignal;
    }) => {
      try {
        if (phase === "vad") await runVad(organization, job, signal);
        else await runBrowser(organization, job, signal);
      } catch (error) {
        const token = leases.current.get(job.id);
        if (!signal.aborted && token) {
          await pauseBrowser(
            organization,
            job.id,
            token,
            error instanceof Error ? error.message : "端末の処理に失敗しました。",
            error instanceof BrowserTranscriptionError
              ? error.failure
              : {
                  stage: phase === "vad" ? "vad" : "inference",
                  code: "request_failed",
                },
          );
        }
      } finally {
        if (activeRun.current?.abort.signal === signal) {
          activeRun.current = undefined;
          setActiveSegment(undefined);
          setDetecting(undefined);
          browserBusy.current = false;
          void client.invalidateQueries({
            queryKey: organizingKey(organization, actor, processingMode),
          });
        }
      }
    },
  });
  const advanceBrowser = advance.mutate;
  const advancing = advance.isPending;
  useEffect(() => {
    if (org === null || !options || !jobs.data) return;
    const currentIds = new Set(jobs.data.map(({ id }) => id));
    for (const id of attempted.current.keys())
      if (!currentIds.has(id)) attempted.current.delete(id);
    for (const id of refreshed.current.keys())
      if (!currentIds.has(id)) refreshed.current.delete(id);
    for (const job of jobs.data) {
      const token = leases.current.get(job.id);
      if (job.browser_run_state !== "active") {
        setBrowserLease(job.id);
        if (activeRun.current?.jobId === job.id && job.browser_run_state != null) {
          activeRun.current.abort.abort();
        }
      } else if (job.state === "failed" && token) {
        void pauseBrowser(org, job.id, token);
      }
      const state = `${job.output_folder_id ?? ""}:${job.generated_count ?? 0}:${job.analyzed_count ?? 0}:${job.naming_count ?? 0}:${job.collection_review?.state ?? ""}`;
      if (refreshed.current.get(job.id) !== state) {
        refreshed.current.set(job.id, state);
        void client.invalidateQueries({ queryKey: driveKeys.all(org) });
      }
    }
    const next = jobs.data
      .map((job) => ({ job, phase: browserPhase(job) }))
      .find(
        ({ job, phase }) =>
          phase &&
          !audioJobFailure(job) &&
          phase !== attempted.current.get(job.id) &&
          !pausing.current.has(job.id) &&
          job.browser_run_state === "active" &&
          leases.current.has(job.id),
      );
    if (next?.phase && !advancing && !browserBusy.current && scope.current) {
      attempted.current.set(next.job.id, next.phase);
      browserBusy.current = true;
      const abort = new AbortController();
      activeRun.current = { jobId: next.job.id, abort };
      advanceBrowser({
        organization: org,
        job: next.job,
        phase: next.phase,
        signal: abort.signal,
      });
    }
  }, [
    jobs.data,
    org,
    options,
    client,
    advanceBrowser,
    advancing,
    pauseBrowser,
    setBrowserLease,
  ]);

  useEffect(() => {
    if (org === null || !options) return;
    const hasBrowserWork = () =>
      (activeRun.current && !activeRun.current.abort.signal.aborted) ||
      jobs.data?.some(
        (job) =>
          job.browser_run_state === "active" &&
          audioJobActive(job) &&
          leases.current.has(job.id) &&
          !pausing.current.has(job.id),
      );
    if (!hasBrowserWork()) return;

    const confirmLeave = (event: BeforeUnloadEvent) => {
      if (!hasBrowserWork()) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", confirmLeave);
    return () => window.removeEventListener("beforeunload", confirmLeave);
  }, [org, options, jobs.data, advancing, localFailures]);

  useEffect(() => {
    if (org === null || !options) return;
    const checking = new Set<number>();
    const interval = window.setInterval(() => {
      const signal = scope.current?.signal;
      if (!signal || signal.aborted) return;
      for (const [id, token] of leases.current) {
        if (pausing.current.has(id) || checking.has(id)) continue;
        checking.add(id);
        void browserStep(signal, browserRequestTimeout, (requestSignal) =>
          transitionBrowserRun(org, id, "heartbeat", token, undefined, requestSignal),
        )
          .catch((error: unknown) => {
            if (
              !signal.aborted &&
              error instanceof ApiError &&
              [401, 403, 404, 409, 422].includes(error.status)
            ) {
              void pauseBrowser(
                org,
                id,
                token,
                "サーバーでブラウザ処理を継続できませんでした。",
                { stage: "lease", code: "lease_rejected" },
              );
            }
          })
          .finally(() => checking.delete(id));
      }
    }, 20_000);
    return () => window.clearInterval(interval);
  }, [org, options, pauseBrowser]);

  const lifecycle = useMutation({
    mutationFn: async ({
      ids,
      action,
      replacement,
    }: {
      ids: number[];
      action: "pause" | "resume" | "end";
      replacement?: Pick<AudioRunRequest, "mode" | "model">;
    }) => {
      if (org === null) return;
      const signal = scope.current?.signal;
      if (!signal || signal.aborted) return;
      const results = await Promise.allSettled(
        ids.map(async (id) => {
          if (action === "pause") {
            const token = leases.current.get(id);
            if (token) await pauseBrowser(org, id, token);
            return;
          }
          const token = crypto.randomUUID();
          const updated = await browserStep(
            signal,
            browserRequestTimeout,
            (requestSignal) =>
              transitionBrowserRun(org, id, action, token, replacement, requestSignal),
          ).catch((error: unknown) => {
            if (!signal.aborted)
              setLocalFailures((previous) => ({
                ...previous,
                [id]:
                  error instanceof Error
                    ? error.message
                    : "処理状態を変更できませんでした。",
              }));
            throw error;
          });
          if (signal.aborted) return;
          await client.cancelQueries({ queryKey: key, exact: true });
          if (signal.aborted) return;
          setBrowserLease(id, action === "resume" ? token : undefined);
          attempted.current.delete(id);
          setLocalFailures((previous) => {
            const copy = { ...previous };
            delete copy[id];
            return copy;
          });
          client.setQueryData<AudioJob[]>(key, (previous) =>
            previous?.map((job) => (job.id === id ? updated : job)),
          );
        }),
      );
      const failed = results.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
    },
    onSettled: () => void client.invalidateQueries({ queryKey: key }),
  });
  const cancelQuotaWait = useMutation({
    mutationFn: async (job: AudioJob) => {
      if (!org || !scope.current) return;
      await cancelAudioQuotaWait(org, job.id);
    },
    onSettled: () => void client.invalidateQueries({ queryKey: key }),
  });
  const retry = useMutation({
    mutationFn: async (job: AudioJob) => {
      if (
        !org ||
        !scope.current ||
        !(
          job.quota_wait_cancelled ||
          audioJobFailure(job, localFailures[job.id])?.retryable
        )
      )
        return;
      if (job.transcription_retryable) {
        await retryAudioTranscription(org, job.id);
        return;
      }
      if (job.collection_review?.state === "failed") {
        await retryAudioCollection(org, job.id);
        return;
      }
      if (job.state === "failed" || job.browser_vad_pending) {
        await retryAudioSplit(org, job.id);
        attempted.current.delete(job.id);
        setLocalFailures((previous) => {
          const copy = { ...previous };
          delete copy[job.id];
          return copy;
        });
        return;
      }
      if (job.processing_options?.transcription === "none") return;
      const { data, available } = await fetchDriveAudioAnalyses(org, job.id);
      for (const { id, analysis } of data) {
        if (!analysis || !canRetryAudioError(analysis.error_code)) continue;
        if (
          available.transcription &&
          analysis.transcription_state === "failed" &&
          job.processing_options?.transcription === "cloud"
        ) {
          await requestDriveAudioAnalysis(org, job.id, {
            segment_id: id,
            operation: "transcription",
          });
        } else if (
          available.summary &&
          job.processing_options?.gemini &&
          (analysis.summary_state === "failed" ||
            analysis.summary?.correction_status === "not_applied" ||
            (analysis.summary_state === "idle" && Boolean(analysis.transcription)))
        ) {
          await requestDriveAudioAnalysis(org, job.id, {
            segment_id: id,
            operation: "summary",
          });
        }
      }
    },
    onSettled: () => {
      setActiveSegment(undefined);
      void client.invalidateQueries({ queryKey: key });
    },
    onError: (error) => toast.show({ tone: "danger", message: error.message }),
  });
  return {
    jobs: visibleJobs,
    options,
    actualModes,
    activeBrowserJobId: advancing ? advance.variables?.job.id : undefined,
    unmanagedBrowserIds,
    interruptibleIds: visibleJobs
      .filter(
        (job) => job.browser_run_state === "active" && ownedBrowserJobs.has(job.id),
      )
      .map(({ id }) => id),
    transition: lifecycle.mutateAsync,
    pendingItems,
    start: startOrganizing,
    startSubmission,
    starting: start.isPending,
    activeSources: new Set([
      ...(pendingSources?.org === org
        ? (pendingSources?.items ?? []).map(({ id }) => id)
        : []),
      ...(jobs.data ?? []).filter(audioJobActive).map(({ source_id }) => source_id),
    ]),
    // 進捗を閉じた後や完了後も含め、一度でも処理を始めた音声。同じ音声を改めて勧めないために使う。
    startedSources: new Set([
      ...pendingItems.map(({ id }) => id),
      ...(jobs.data ?? []).map(({ source_id }) => source_id),
    ]),
    detecting,
    retry: retry.mutate,
    cancelQuotaWait: cancelQuotaWait.mutate,
    cancellingQuotaWait: cancelQuotaWait.isPending,
    busy: start.isPending || retry.isPending || advance.isPending,
    changingRun: lifecycle.isPending,
    visibility,
    setVisibility,
    showProgress: beginProgress,
    dismissInactive,
    hasHiddenProgress,
    actor,
    activeSegment,
    localFailures,
  };
}
