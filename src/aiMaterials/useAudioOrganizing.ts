import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DriveItem } from "../api/schemas";
import { useToast } from "../components/ToastProvider";
import { driveKeys } from "../drive/api";
import {
  completeBrowserVad,
  fetchAudioJobs,
  queueAudioJobs,
  retryAudioCollection,
  retryAudioSplit,
  type AudioJob,
  type AudioOrganizingOptions,
} from "./audioJobs";
import {
  driveAudioAnalysesKey,
  fetchDriveAudioAnalyses,
  requestDriveAudioAnalysis,
} from "./driveAudioAnalysisApi";
import { audioWaveformKey } from "./audioWaveform";

export const audioJobActive = (job: AudioJob) =>
  job.state === "queued" ||
  job.state === "running" ||
  !!job.analysis_running ||
  browserPending(job) ||
  collectionPending(job);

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
  const [visibility, setVisibility] = useState<"expanded" | "minimized" | "dismissed">(
    "minimized",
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
  const [localFailures, setLocalFailures] = useState<Record<number, string>>({});
  const [progressJobs, setProgressJobs] = useState<{
    org: number | null;
    actor: number | undefined;
    snapshot: AudioJob[] | undefined;
    ids: Set<number>;
  }>({ org, actor, snapshot: undefined, ids: new Set() });
  const key = ["audio-organizing", org, actor];
  useEffect(() => {
    const abort = new AbortController();
    scope.current = abort;
    attempted.current.clear();
    starting.current.clear();
    submissions.current = Promise.resolve();
    refreshed.current.clear();
    browserBusy.current = false;
    return () => abort.abort();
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
          job.state === "queued" ||
          job.state === "running" ||
          job.analysis_running ||
          ((browserPending(job) || collectionPending(job)) && !localFailures[job.id]),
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
          (audioJobActive(job) && !localFailures[job.id]),
      )
      .map(({ id }) => id);
    setProgressJobs({ org, actor, snapshot: jobs.data, ids: new Set(ids) });
  }
  const visibleJobs = (jobs.data ?? []).filter(({ id }) => progressJobs.ids.has(id));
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
      ids: new Set(
        (jobs.data ?? [])
          .filter((job) => audioJobActive(job) && !localFailures[job.id])
          .map(({ id }) => id),
      ),
    });
  }, [org, actor, jobs.data, localFailures]);

  const start = useMutation({
    mutationFn: async ({
      items,
      signal,
    }: {
      items: DriveItem[];
      signal: AbortSignal;
    }) => {
      if (!org || !options) return;
      signal.throwIfAborted();
      const submit = async () => {
        signal.throwIfAborted();
        const submitted = await queueAudioJobs(
          org,
          items.map(({ id }) => id),
          null,
          crypto.randomUUID(),
          undefined,
          true,
        );
        signal.throwIfAborted();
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
    (items: DriveItem[], show = true) => {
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
      submit({ items: next, signal });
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
    await completeBrowserVad(organization, job.id, result);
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
    const { transcribeInBrowser } = await import("./browserTranscription");
    for (const { id, drive_item_id, analysis } of segments.data) {
      if (analysis?.transcription_state === "succeeded") continue;
      signal.throwIfAborted();
      setActiveSegment({ jobId: job.id, segmentId: id });
      const output = await transcribeInBrowser(
        organization,
        drive_item_id,
        "ja",
        signal,
      );
      signal.throwIfAborted();
      const saved = await requestDriveAudioAnalysis(organization, job.id, {
        ...output,
        segment_id: id,
        operation: "browser_transcription",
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
            const updated = await completeBrowserVad(organization, job.id, null).catch(
              () => null,
            );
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
        if (!signal.aborted) {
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
      const state = `${job.output_folder_id ?? ""}:${job.generated_count ?? 0}:${job.analyzed_count ?? 0}:${job.naming_count ?? 0}:${job.collection_review?.state ?? ""}`;
      if (job.output_folder_id && refreshed.current.get(job.id) !== state) {
        refreshed.current.set(job.id, state);
        void client.invalidateQueries({ queryKey: driveKeys.all(org) });
      }
    }
    const next = jobs.data
      .map((job) => ({ job, phase: browserPhase(job) }))
      .find(({ job, phase }) => phase && phase !== attempted.current.get(job.id));
    if (next?.phase && !advancing && !browserBusy.current && scope.current) {
      attempted.current.set(next.job.id, next.phase);
      browserBusy.current = true;
      advanceBrowser({
        organization: org,
        job: next.job,
        phase: next.phase,
        signal: scope.current.signal,
      });
    }
  }, [jobs.data, org, options, client, advanceBrowser, advancing]);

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
        await runBrowser(org, job, scope.current.signal);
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
    visibility,
    setVisibility,
    showProgress: beginProgress,
    actor,
    activeSegment,
    localFailures,
  };
}
