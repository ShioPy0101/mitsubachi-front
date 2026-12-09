import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DriveItem } from "../api/schemas";
import { useToast } from "../components/ToastProvider";
import { driveKeys } from "../drive/api";
import {
  fetchAudioJobs,
  queueAudioJobs,
  retryAudioSplit,
  type AudioJob,
  type AudioOrganizingOptions,
} from "./audioJobs";
import {
  fetchDriveAudioAnalyses,
  requestDriveAudioAnalysis,
} from "./driveAudioAnalysisApi";
import type { BrowserVadResult } from "./browserVad";

export const audioJobActive = (job: AudioJob) =>
  job.state === "queued" ||
  job.state === "running" ||
  !!job.analysis_running ||
  browserPending(job);

function browserPending(job: AudioJob) {
  return (
    job.state === "completed" &&
    job.processing_options?.transcription === "browser" &&
    !job.analysis_running &&
    (job.generated_count ?? 0) > (job.transcribed_count ?? job.analyzed_count ?? 0)
  );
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
  const showProgress = useCallback(() => setVisibility("expanded"), []);
  const [working, setWorking] = useState<string>();
  const [detecting, setDetecting] = useState<string>();
  const [pendingSources, setPendingSources] = useState<{
    org: number;
    ids: number[];
  }>();
  const starting = useRef(new Set<number>());
  const submissions = useRef<Promise<unknown>>(Promise.resolve());
  const scope = useRef<AbortController | null>(null);
  const attempted = useRef(new Set<number>());
  const refreshed = useRef(new Map<number, string>());
  const browserBusy = useRef(false);
  const [localFailures, setLocalFailures] = useState<Record<number, string>>({});
  const [sourceFailures, setSourceFailures] = useState<
    { item: DriveItem; reason: string; organizationId: number }[]
  >([]);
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
      (await fetchAudioJobs(org!)).filter((job) => !!job.processing_options),
    refetchInterval: (query) =>
      query.state.data?.some(
        (job) =>
          job.state === "queued" ||
          job.state === "running" ||
          job.analysis_running ||
          browserPending(job),
      )
        ? 2000
        : false,
  });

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
      setSourceFailures((previous) =>
        previous.filter(({ item }) => !items.some(({ id }) => id === item.id)),
      );
      const submit = async () => {
        signal.throwIfAborted();
        let results: Record<number, BrowserVadResult> | undefined;
        const accepted: DriveItem[] = [];
        if (options.detection === "browser_vad") {
          const { detectBrowserSpeech } = await import("./browserVad");
          results = {};
          for (const item of items) {
            setDetecting(`${item.name}の発話区間を検出中`);
            try {
              results[item.id] = await detectBrowserSpeech(
                org,
                { itemId: item.id },
                signal,
              );
              accepted.push(item);
            } catch (error) {
              signal.throwIfAborted();
              const reason =
                error instanceof Error
                  ? error.message
                  : "端末の発話検出に失敗しました。";
              setSourceFailures((previous) => [
                ...previous,
                { item, reason, organizationId: org },
              ]);
            }
          }
        } else {
          accepted.push(...items);
        }
        if (!accepted.length) return;
        setDetecting("音声素材整理を登録中");
        signal.throwIfAborted();
        const submitted = await queueAudioJobs(
          org,
          accepted.map(({ id }) => id),
          null,
          crypto.randomUUID(),
          results,
          true,
        );
        client.setQueryData<AudioJob[]>(key, (previous = []) => [
          ...submitted,
          ...previous.filter((job) => !submitted.some(({ id }) => id === job.id)),
        ]);
        void client.invalidateQueries({ queryKey: key });
      };
      // 新規アップロードが複数同時に終わっても、発話検出Workerは一度に1件実行する。
      const next = submissions.current.then(submit, submit);
      submissions.current = next;
      try {
        await next;
      } finally {
        if (!signal.aborted) {
          for (const { id } of items) starting.current.delete(id);
          if (org !== null) setPendingSources({ org, ids: [...starting.current] });
          setDetecting(undefined);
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
      setPendingSources({ org, ids: [...starting.current] });
      if (show) showProgress();
      submit({ items: next, signal });
    },
    [org, options, showProgress, submit],
  );

  const runBrowser = async (
    organization: number,
    job: AudioJob,
    signal: AbortSignal,
  ) => {
    const segments = await fetchDriveAudioAnalyses(organization, job.id);
    const { transcribeInBrowser } = await import("./browserTranscription");
    for (const { id, name, drive_item_id, analysis } of segments.data) {
      if (analysis?.transcription_state === "succeeded") continue;
      signal.throwIfAborted();
      const output = await transcribeInBrowser(
        organization,
        drive_item_id,
        "ja",
        signal,
        () => setWorking(`${name}を文字起こし中`),
      );
      signal.throwIfAborted();
      await requestDriveAudioAnalysis(organization, job.id, {
        ...output,
        segment_id: id,
        operation: "browser_transcription",
      });
    }
  };

  const advance = useMutation({
    mutationFn: async ({
      organization,
      job,
      signal,
    }: {
      organization: number;
      job: AudioJob;
      signal: AbortSignal;
    }) => {
      try {
        await runBrowser(organization, job, signal);
      } catch (error) {
        if (!signal.aborted)
          setLocalFailures((previous) => ({
            ...previous,
            [job.id]:
              error instanceof Error ? error.message : "端末の処理に失敗しました。",
          }));
      } finally {
        if (!signal.aborted) {
          setWorking(undefined);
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
    for (const job of jobs.data) {
      const state = `${job.output_folder_id ?? ""}:${job.analyzed_count ?? 0}:${job.naming_count ?? 0}`;
      if (job.output_folder_id && refreshed.current.get(job.id) !== state) {
        refreshed.current.set(job.id, state);
        void client.invalidateQueries({ queryKey: driveKeys.all(org) });
      }
    }
    const next = jobs.data.find(
      (job) => browserPending(job) && !attempted.current.has(job.id),
    );
    if (next && !advancing && !browserBusy.current && scope.current) {
      attempted.current.add(next.id);
      browserBusy.current = true;
      advanceBrowser({ organization: org, job: next, signal: scope.current.signal });
    }
  }, [jobs.data, org, options, client, advanceBrowser, advancing]);

  const retry = useMutation({
    mutationFn: async (job: AudioJob) => {
      if (!org || !scope.current) return;
      if (job.state === "failed") {
        await retryAudioSplit(org, job.id);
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
      setWorking(undefined);
      void client.invalidateQueries({ queryKey: key });
    },
    onError: (error) => toast.show({ tone: "danger", message: error.message }),
  });
  return {
    sourceFailures: sourceFailures.filter(
      ({ organizationId }) => organizationId === org,
    ),
    jobs: jobs.data ?? [],
    start: startOrganizing,
    activeSources: new Set([
      ...(pendingSources?.org === org ? (pendingSources?.ids ?? []) : []),
      ...(jobs.data ?? []).filter(audioJobActive).map(({ source_id }) => source_id),
    ]),
    detecting,
    retry: retry.mutate,
    busy: start.isPending || retry.isPending || advance.isPending,
    visibility,
    setVisibility,
    showProgress,
    working,
    localFailures,
  };
}
