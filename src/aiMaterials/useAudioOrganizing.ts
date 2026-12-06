import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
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

function browserPending(job: AudioJob) {
  return (
    job.state === "completed" &&
    job.processing_options?.transcription === "browser" &&
    !job.analysis_running &&
    (job.generated_count ?? 0) > (job.analyzed_count ?? 0) + (job.failed_count ?? 0)
  );
}

export function useAudioOrganizing(
  org: number | null,
  actor: number | undefined,
  options: AudioOrganizingOptions | null | undefined,
) {
  const client = useQueryClient();
  const toast = useToast();
  const [visibility, setVisibility] = useState<"expanded" | "minimized" | "closed">(
    "closed",
  );
  const [working, setWorking] = useState<string>();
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
    mutationFn: async (items: DriveItem[]) => {
      if (!org || !options || !scope.current) return;
      const { signal } = scope.current;
      setVisibility("expanded");
      setSourceFailures((previous) =>
        previous.filter(({ item }) => !items.some(({ id }) => id === item.id)),
      );
      try {
        let results: Record<number, BrowserVadResult> | undefined;
        const accepted: DriveItem[] = [];
        if (options.detection === "browser_vad") {
          const { detectBrowserSpeech } = await import("./browserVad");
          results = {};
          for (const item of items) {
            setWorking(`${item.name}の発話区間を検出中`);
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
        setWorking("音声素材整理を登録中");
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
      } finally {
        if (!signal.aborted) setWorking(undefined);
      }
    },
    onError: (error) => {
      if (error.name !== "AbortError")
        toast.show({ tone: "danger", message: error.message });
    },
  });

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
        (message) => setWorking(`${name} ${message}`),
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
      const state = `${job.output_folder_id ?? ""}:${job.analyzed_count ?? 0}`;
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
    start: start.mutate,
    retry: retry.mutate,
    busy: start.isPending || retry.isPending || advance.isPending,
    visibility,
    setVisibility,
    working,
    localFailures,
  };
}
