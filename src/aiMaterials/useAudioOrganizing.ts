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
  retryAudioCollection,
  retryAudioSplit,
  transitionBrowserRun,
  type AudioRunRequest,
  type AudioJob,
  type AudioOrganizingOptions,
} from "./audioJobs";
import {
  driveAudioAnalysesKey,
  fetchDriveAudioAnalyses,
  requestDriveAudioAnalysis,
} from "./driveAudioAnalysisApi";
import type { AudioMode, AudioModel, AudioRunSettings } from "./audioRunSettings";
import type { BrowserTranscriptionSession } from "./browserTranscription";
import { audioWaveformKey } from "./audioWaveform";

export const audioJobActive = (job: AudioJob) =>
  job.browser_run_state !== "interrupted" &&
  job.browser_run_state !== "ended" &&
  (job.state === "queued" ||
    job.state === "running" ||
    !!job.analysis_running ||
    browserPending(job) ||
    collectionPending(job));

function collectionPending(job: AudioJob) {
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
    !job.analysis_running &&
    (job.generated_count ?? 0) > (job.transcribed_count ?? job.analyzed_count ?? 0)
  );
}

function browserPhase(job: AudioJob): "vad" | "transcription" | undefined {
  if (job.state === "queued" && job.browser_vad_pending) return "vad";
  if (browserPending(job)) return "transcription";
}

export function useAudioOrganizing(
  org: number | null,
  actor: number | undefined,
  options: AudioOrganizingOptions | null | undefined,
) {
  const client = useQueryClient();
  const toast = useToast();
  const [visibility, setVisibility] = useState<"expanded" | "minimized">("minimized");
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
  const key = ["audio-organizing", org, actor];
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
    setActualModes({});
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
    queryFn: async () =>
      uniqueJobs(
        (await fetchAudioJobs(org!)).filter((job) => !!job.processing_options),
      ),
    refetchInterval: (query) =>
      query.state.data?.some(
        (job) =>
          job.browser_run_state === "active" ||
          (audioJobActive(job) && !localFailures[job.id]),
      )
        ? 2000
        : false,
  });
  const sameScope = progressJobs.org === org && progressJobs.actor === actor;
  if (!sameScope || progressJobs.snapshot !== jobs.data) {
    // 履歴を取得しても、進行中に追跡し始めたジョブだけを完了後まで表示する。
    const ids = (jobs.data ?? [])
      .filter(
        (job) =>
          (sameScope && progressJobs.ids.has(job.id)) ||
          (audioJobActive(job) && !localFailures[job.id]) ||
          (job.browser_run_state === "interrupted" &&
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
              job.browser_run_state === "interrupted" &&
              progressJobs.hiddenInterruptedIds.has(job.id),
          )
          .map(({ id }) => id),
      ),
    });
  }
  const visibleJobs = (jobs.data ?? []).filter(({ id }) => progressJobs.ids.has(id));
  const dismissInactive = () => {
    setProgressJobs({
      ...progressJobs,
      ids: new Set(
        visibleJobs
          .filter((job) => audioJobActive(job) && !localFailures[job.id])
          .map(({ id }) => id),
      ),
      hiddenInterruptedIds: new Set([
        ...progressJobs.hiddenInterruptedIds,
        ...visibleJobs
          .filter((job) => job.browser_run_state === "interrupted")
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
  const beginProgress = useCallback(() => {
    setVisibility("expanded");
    setProgressJobs({
      org,
      actor,
      snapshot: jobs.data,
      hiddenInterruptedIds: new Set(),
      ids: new Set(
        (jobs.data ?? [])
          .filter(
            (job) =>
              (audioJobActive(job) && !localFailures[job.id]) ||
              job.browser_run_state === "interrupted",
          )
          .map(({ id }) => id),
      ),
    });
  }, [org, actor, jobs.data, localFailures]);

  const start = useMutation({
    mutationFn: async ({
      items,
      signal,
      run,
      destination,
    }: {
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
        const request: AudioRunRequest | undefined = run && {
          scope: run.scope,
          mode: run.mode,
          model: run.model,
          routing: run.destination === "auto",
        };
        const submitted = await queueAudioJobs(
          org,
          items.map(({ id }) => id),
          destination,
          crypto.randomUUID(),
          undefined,
          true,
          request,
          lease,
          false,
        );
        signal.throwIfAborted();
        if (lease)
          for (const job of submitted) {
            if (job.browser_run_state === "active") leases.current.set(job.id, lease);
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

  const submit = start.mutate;
  const startOrganizing = useCallback(
    (
      items: DriveItem[],
      show = true,
      run?: AudioRunSettings,
      destination: number | null = null,
    ) => {
      const signal = scope.current?.signal;
      if (org === null || !options || !signal || signal.aborted) return;
      const next = items.filter(({ id }) => !starting.current.has(id));
      if (!next.length) return;
      for (const { id } of next) starting.current.add(id);
      setPendingSources((previous) => ({
        org,
        items: [...(previous?.org === org ? previous.items : []), ...next],
      }));
      if (show) beginProgress();
      submit({ items: next, signal, run, destination });
    },
    [org, options, beginProgress, submit],
  );

  const runVad = async (organization: number, job: AudioJob, signal: AbortSignal) => {
    const { detectBrowserSpeech } = await import("./browserVad");
    signal.throwIfAborted();
    setDetecting(`${job.source_name ?? "元音声"}の発話区間を検出中`);
    const { result, waveform } = await detectBrowserSpeech(
      organization,
      { itemId: job.source_id },
      signal,
    );
    signal.throwIfAborted();
    await completeBrowserVad(organization, job.id, result, leases.current.get(job.id));
    client.setQueryData(audioWaveformKey(organization, job.id, actor), waveform);
  };

  const runBrowser = async (
    organization: number,
    job: AudioJob,
    signal: AbortSignal,
  ) => {
    const analysisKey = driveAudioAnalysesKey(organization, job.id, actor);
    const segments = await client.fetchQuery({
      queryKey: analysisKey,
      queryFn: () => fetchDriveAudioAnalyses(organization, job.id),
    });
    if (!segments.available.browser_transcription)
      throw new Error("現在の組織設定ではブラウザで文字起こしできません。");
    const { transcribeInBrowser, BrowserTranscriptionSession } =
      await import("./browserTranscription");
    signal.throwIfAborted();
    session.current ??= new BrowserTranscriptionSession();
    for (const { id, drive_item_id, analysis } of segments.data) {
      if (analysis?.transcription_state === "succeeded") continue;
      signal.throwIfAborted();
      setActiveSegment({ jobId: job.id, segmentId: id });
      const output = await transcribeInBrowser(
        organization,
        drive_item_id,
        "ja",
        signal,
        undefined,
        {
          mode: job.processing_options?.mode,
          model: job.processing_options?.model,
          session: session.current,
          onAttempt: (attempt) =>
            setActualModes((previous) => ({
              ...previous,
              [job.id]: {
                mode: attempt.startsWith("wasm") ? "standard" : "fast",
                model:
                  attempt === "webgpu-turbo"
                    ? "large"
                    : attempt.endsWith("tiny")
                      ? "small"
                      : "medium",
              },
            })),
        },
      );
      signal.throwIfAborted();
      const saved = await requestDriveAudioAnalysis(organization, job.id, {
        ...output,
        segment_id: id,
        operation: "browser_transcription",
        ...(leases.current.has(job.id)
          ? { browser_lease: leases.current.get(job.id) }
          : {}),
      });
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
      if (!signal.aborted) setActiveSegment(undefined);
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
        if (!signal.aborted) {
          if (phase === "vad") {
            const updated = await completeBrowserVad(
              organization,
              job.id,
              null,
              leases.current.get(job.id),
            ).catch(() => null);
            if (signal.aborted) return;
            if (updated && updated.state !== "failed") return;
          }
          setLocalFailures((previous) => ({
            ...previous,
            [job.id]:
              error instanceof Error ? error.message : "端末の処理に失敗しました。",
          }));
        }
      } finally {
        if (activeRun.current?.abort.signal === signal) {
          activeRun.current = undefined;
          setActiveSegment(undefined);
          setDetecting(undefined);
          browserBusy.current = false;
          void client.invalidateQueries({
            queryKey: ["audio-organizing", organization, actor],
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
      if (job.browser_run_state !== "active") {
        leases.current.delete(job.id);
        if (
          activeRun.current?.jobId === job.id &&
          job.browser_run_state === "interrupted"
        ) {
          activeRun.current.abort.abort();
        }
      }
      const state = `${job.output_folder_id ?? ""}:${job.generated_count ?? 0}:${job.analyzed_count ?? 0}:${job.naming_count ?? 0}:${job.collection_review?.state ?? ""}`;
      if (job.output_folder_id && refreshed.current.get(job.id) !== state) {
        refreshed.current.set(job.id, state);
        void client.invalidateQueries({ queryKey: driveKeys.all(org) });
      }
    }
    const next = jobs.data
      .map((job) => ({ job, phase: browserPhase(job) }))
      .find(
        ({ job, phase }) =>
          phase &&
          phase !== attempted.current.get(job.id) &&
          !pausing.current.has(job.id) &&
          (job.browser_run_state == null ||
            (job.browser_run_state === "active" && leases.current.has(job.id))),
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
  }, [jobs.data, org, options, client, advanceBrowser, advancing]);

  useEffect(() => {
    if (org === null || !options) return;
    const hasBrowserWork = () =>
      (activeRun.current && !activeRun.current.abort.signal.aborted) ||
      jobs.data?.some(
        (job) =>
          job.browser_run_state === "active" &&
          audioJobActive(job) &&
          !localFailures[job.id] &&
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
    const interval = window.setInterval(() => {
      for (const [id, token] of leases.current) {
        if (pausing.current.has(id)) continue;
        void transitionBrowserRun(org, id, "heartbeat", token).catch(
          async (error: unknown) => {
            if (
              error instanceof ApiError &&
              [403, 409].includes(error.status) &&
              leases.current.get(id) === token
            ) {
              leases.current.delete(id);
              if (activeRun.current?.jobId === id) activeRun.current.abort.abort();
              await transitionBrowserRun(org, id, "pause", token).catch(() => {});
            }
            void client.invalidateQueries({
              queryKey: ["audio-organizing", org, actor],
            });
          },
        );
      }
    }, 20_000);
    return () => window.clearInterval(interval);
  }, [org, actor, options, client]);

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
      const abort = scope.current;
      if (action === "pause") {
        for (const id of ids) pausing.current.add(id);
        if (!activeRun.current || ids.includes(activeRun.current.jobId)) {
          activeRun.current?.abort.abort();
          session.current?.dispose();
        }
      }
      const results = await Promise.allSettled(
        ids.map(async (id) => {
          const token =
            action === "pause" ? leases.current.get(id) : crypto.randomUUID();
          if (!token || abort?.signal.aborted) return;
          const updated = await transitionBrowserRun(
            org,
            id,
            action,
            token,
            replacement,
          );
          if (abort?.signal.aborted) return;
          if (action === "resume") leases.current.set(id, token);
          else leases.current.delete(id);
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
      for (const id of ids) pausing.current.delete(id);
      const failed = results.find((result) => result.status === "rejected");
      if (failed?.status === "rejected") throw failed.reason;
    },
    onSettled: () => void client.invalidateQueries({ queryKey: key }),
    onError: (error) => toast.show({ tone: "danger", message: error.message }),
  });
  const retry = useMutation({
    mutationFn: async (job: AudioJob) => {
      if (!org || !scope.current) return;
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
      if (job.processing_options?.transcription === "browser") {
        setLocalFailures((previous) => {
          const copy = { ...previous };
          delete copy[job.id];
          return copy;
        });
        attempted.current.delete(job.id);
      }
      const { data } = await fetchDriveAudioAnalyses(org, job.id);
      for (const { id, analysis } of data) {
        if (
          analysis?.transcription_state === "failed" &&
          job.processing_options?.transcription === "cloud"
        ) {
          await requestDriveAudioAnalysis(org, job.id, {
            segment_id: id,
            operation: "transcription",
          });
        } else if (
          analysis?.summary_state === "failed" ||
          analysis?.summary?.correction_status === "not_applied" ||
          (job.processing_options?.gemini &&
            analysis?.summary_state === "idle" &&
            Boolean(analysis?.transcription))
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
    interruptibleIds: visibleJobs
      .filter((job) => job.browser_run_state === "active" && leases.current.has(job.id))
      .map(({ id }) => id),
    transition: lifecycle.mutateAsync,
    pendingItems,
    start: startOrganizing,
    activeSources: new Set([
      ...(pendingSources?.org === org
        ? (pendingSources?.items ?? []).map(({ id }) => id)
        : []),
      ...(jobs.data ?? []).filter(audioJobActive).map(({ source_id }) => source_id),
    ]),
    detecting,
    retry: retry.mutate,
    busy: start.isPending || retry.isPending || advance.isPending,
    changingRun: lifecycle.isPending,
    visibility,
    setVisibility,
    showProgress: beginProgress,
    dismissInactive,
    hasHiddenInterruptedJobs: progressJobs.hiddenInterruptedIds.size > 0,
    actor,
    activeSegment,
    localFailures,
  };
}
