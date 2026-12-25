import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Link } from "react-router-dom";

import { errorMessage } from "../../api/errors";
import { useAuth } from "../../auth/useAuth";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { formatDateTime } from "../../components/auditFormat";
import { audioJobFailure } from "../audioJobFailure";
import type { AudioJob } from "../audioJobs";
import { quotaResumeLabel } from "../audioJobs";
import {
  audioSubmissionKeys,
  fetchAudioSubmission,
  fetchAudioSubmissions,
  submissionActive,
  type AudioSubmission,
  type SubmissionUsage,
} from "../audioSubmissions";
import { audioJobActive, type useAudioOrganizing } from "../useAudioOrganizing";

const pollInterval = 5000;

const stateLabels: Record<AudioSubmission["state"], string> = {
  preparing: "準備中",
  processing: "処理中",
  interrupted: "中断中",
  completed: "完了",
  completed_with_errors: "一部失敗",
  failed: "失敗",
};

export function useSubmissions(organizationId: number, actor?: number) {
  return useInfiniteQuery({
    queryKey: audioSubmissionKeys.list(organizationId, actor),
    queryFn: ({ pageParam, signal }) =>
      fetchAudioSubmissions(organizationId, pageParam, signal),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.meta.next_before ?? undefined,
    refetchInterval: ({ state }) =>
      state.data?.pages.some(({ data }) => data.some(submissionActive))
        ? pollInterval
        : false,
  });
}

// 回数の値は Ruby が数えたものをそのまま出す。画面では計算しない。
export function SubmissionUsageText({ usage }: { usage?: SubmissionUsage }) {
  if (!usage) return null;
  if (usage.limit === null)
    return <p className="batch-usage">本日の実行回数：{usage.used} 回（上限なし）</p>;
  return (
    <p className="batch-usage">
      本日の実行回数：{usage.used} / {usage.limit} 回（残り {usage.remaining ?? 0} 回、
      {quotaResumeLabel(usage.resets_at)}に切り替わります）
    </p>
  );
}

export function SubmissionHistory({
  organizationId,
  query,
  controller,
}: {
  organizationId: number;
  query: ReturnType<typeof useSubmissions>;
  controller: ReturnType<typeof useAudioOrganizing>;
}) {
  const [opened, setOpened] = useState<string | null>(null);
  const titleId = useId();
  const submissions = query.data?.pages.flatMap(({ data }) => data) ?? [];
  return (
    <section className="batch-history" aria-labelledby={titleId}>
      <h2 id={titleId}>履歴</h2>
      {query.isPending ? (
        <LoadingIndicator label="履歴を読み込んでいます" />
      ) : query.isError && !query.data ? (
        <ErrorState
          message={errorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      ) : submissions.length === 0 ? (
        <p>まだ一括処理を行っていません。</p>
      ) : (
        <ul>
          {submissions.map((submission) => {
            const open = opened === submission.submission_id;
            const started = formatDateTime(submission.started_at);
            return (
              <li key={submission.submission_id}>
                <div className="batch-history-row">
                  <span
                    className="upload-progress-status"
                    data-tone={
                      submissionActive(submission)
                        ? "running"
                        : submission.state === "completed"
                          ? "done"
                          : submission.state === "interrupted"
                            ? "attention"
                            : "failed"
                    }
                  >
                    {stateLabels[submission.state]}
                  </span>
                  <span>{started}</span>
                  <span>
                    {submission.completed_count} / {submission.source_count} 件完了
                    {submission.failed_count > 0 &&
                      `・失敗 ${submission.failed_count} 件`}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-expanded={open}
                    aria-label={`${started}に開始した一括処理の詳細を${open ? "閉じる" : "表示"}`}
                    onClick={() => setOpened(open ? null : submission.submission_id)}
                  >
                    {open ? "閉じる" : "詳細"}
                  </Button>
                </div>
                {open && (
                  <SubmissionDetail
                    organizationId={organizationId}
                    submissionId={submission.submission_id}
                    controller={controller}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {query.hasNextPage && (
        <Button
          type="button"
          variant="secondary"
          loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          さらに表示
        </Button>
      )}
    </section>
  );
}

function jobStatus(job: AudioJob) {
  const failure = audioJobFailure(job);
  if (failure) return `${failure.label}に失敗しました：${failure.message}`;
  if (job.quota_wait_cancelled) return "待機を取り消しました";
  if (job.browser_run_state === "interrupted") return "中断中";
  if (job.browser_run_state === "ended") return "終了しました";
  if (!audioJobActive(job)) return "完了";
  return job.waiting_for_submission ? "ほかの音声の準備待ち" : "処理中";
}

function SubmissionDetail({
  organizationId,
  submissionId,
  controller,
}: {
  organizationId: number;
  submissionId: string;
  controller: ReturnType<typeof useAudioOrganizing>;
}) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: audioSubmissionKeys.detail(organizationId, user?.id, submissionId),
    queryFn: ({ signal }) => fetchAudioSubmission(organizationId, submissionId, signal),
    refetchInterval: ({ state }) =>
      state.data && submissionActive(state.data) ? pollInterval : false,
  });
  if (query.isPending) return <LoadingIndicator label="詳細を読み込んでいます" />;
  if (!query.data)
    return (
      <ErrorState
        message={errorMessage(query.error)}
        onRetry={() => void query.refetch()}
      />
    );
  const drive = `/organizations/${organizationId}/drive`;
  return (
    <ul className="batch-history-jobs">
      {query.data.jobs.map((job) => (
        <li key={job.id}>
          <span className="batch-source-name">{job.source_name ?? "音声"}</span>
          <span className="batch-source-state">{jobStatus(job)}</span>
          <span className="batch-history-links">
            <Link to={`${drive}?audioPreview=${job.source_id}`}>音声を開く</Link>
            {job.output_folder_id && (
              <Link to={`${drive}/folder/${job.output_folder_id}`}>生成先を開く</Link>
            )}
            {(audioJobFailure(job)?.retryable || job.quota_wait_cancelled) && (
              <Button
                type="button"
                variant="ghost"
                disabled={controller.busy}
                onClick={() => {
                  controller.retry(job, { onSettled: () => void query.refetch() });
                }}
              >
                {job.quota_wait_cancelled ? "再開" : "再試行"}
              </Button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
