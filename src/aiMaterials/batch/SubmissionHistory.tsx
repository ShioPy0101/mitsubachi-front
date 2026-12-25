import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";

import { errorMessage } from "../../api/errors";
import { useAuth } from "../../auth/useAuth";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { formatDateTime } from "../../components/auditFormat";
import { audioJobFailure } from "../audioJobFailure";
import { quotaResumeLabel } from "../audioJobs";
import { OrganizedAudioLinks } from "../OrganizedAudioLinks";
import {
  audioSubmissionKeys,
  fetchAudioSubmission,
  fetchAudioSubmissions,
  submissionActive,
  type AudioSubmission,
  type SubmissionJob,
  type SubmissionUsage,
} from "../audioSubmissions";
import { audioJobActive, type useAudioOrganizing } from "../useAudioOrganizing";
import {
  MaterialPreview,
  SubmissionMaterials,
  type OpenMaterial,
} from "./SubmissionMaterials";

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
  // undefined は、まだ人が開閉していない状態。結果へすぐ飛べるよう、最新の1件を開いておく。
  const [opened, setOpened] = useState<string | null>();
  // 「素材を表示」で開いた履歴。
  const [materialsOf, setMaterialsOf] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: number; name: string } | null>(null);
  const titleId = useId();
  const submissions = query.data?.pages.flatMap(({ data }) => data) ?? [];
  const openedId = opened === undefined ? submissions[0]?.submission_id : opened;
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
            const open = openedId === submission.submission_id;
            const materials = submissionActive(submission)
              ? 0
              : (submission.material_count ?? 0);
            const showsMaterials = open && materialsOf === submission.submission_id;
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
                    {materials > 0 && `・素材 ${materials} 件`}
                  </span>
                  <span className="batch-history-actions">
                    {materials > 0 && (
                      <Button
                        type="button"
                        variant="secondary"
                        aria-expanded={showsMaterials}
                        aria-label={`${started}に開始した一括処理の素材を${showsMaterials ? "隠す" : "表示"}`}
                        onClick={() => {
                          setOpened(submission.submission_id);
                          setMaterialsOf(
                            showsMaterials ? null : submission.submission_id,
                          );
                        }}
                      >
                        {showsMaterials ? "素材を隠す" : "素材を表示"}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      aria-expanded={open}
                      aria-label={`${started}に開始した一括処理の詳細を${open ? "閉じる" : "表示"}`}
                      onClick={() => {
                        setOpened(open ? null : submission.submission_id);
                        setMaterialsOf(null);
                      }}
                    >
                      {open ? "閉じる" : "詳細"}
                    </Button>
                  </span>
                </div>
                {open && (
                  <SubmissionDetail
                    // 開き方が変わったら、元音声ごとの開閉も最初に戻す。
                    key={String(showsMaterials)}
                    showMaterials={showsMaterials}
                    onOpenMaterial={setPreview}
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
      <MaterialPreview
        organizationId={organizationId}
        material={preview}
        onClose={() => setPreview(null)}
      />
    </section>
  );
}

function jobStatus(job: SubmissionJob) {
  const failure = audioJobFailure(job);
  if (failure) return `${failure.label}に失敗しました：${failure.message}`;
  if (job.quota_wait_cancelled) return "待機を取り消しました";
  if (job.browser_run_state === "interrupted") return "中断中";
  if (job.browser_run_state === "ended") return "終了しました";
  if (!audioJobActive(job))
    return job.processing_options?.naming_only
      ? "完了（元ファイルのまま整理）"
      : "完了";
  return job.waiting_for_submission ? "ほかの音声の準備待ち" : "処理中";
}

function SubmissionDetail({
  organizationId,
  submissionId,
  controller,
  showMaterials,
  onOpenMaterial,
}: {
  organizationId: number;
  submissionId: string;
  showMaterials: boolean;
  onOpenMaterial: OpenMaterial;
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
  // 素材は元音声ごとに読む。録音が多い処理で一斉に読まないよう、最初の1つだけを開いておく。
  const first = showMaterials
    ? query.data.jobs.find((job) => job.material_count && !audioJobActive(job))?.id
    : undefined;
  return (
    <ul className="batch-history-jobs">
      {query.data.jobs.map((job) => (
        <JobRow
          key={job.id}
          organizationId={organizationId}
          submissionId={submissionId}
          job={job}
          initiallyOpen={job.id === first}
          busy={controller.busy}
          onRetry={() =>
            controller.retry(job, { onSettled: () => void query.refetch() })
          }
          onOpenMaterial={onOpenMaterial}
        />
      ))}
    </ul>
  );
}

function JobRow({
  organizationId,
  submissionId,
  job,
  initiallyOpen,
  busy,
  onRetry,
  onOpenMaterial,
}: {
  organizationId: number;
  submissionId: string;
  job: SubmissionJob;
  initiallyOpen: boolean;
  busy: boolean;
  onRetry: () => void;
  onOpenMaterial: OpenMaterial;
}) {
  const [toggled, setToggled] = useState<boolean>();
  const open = toggled ?? initiallyOpen;
  const name = job.source_name ?? "音声";
  // 処理中は素材の名前や場所がまだ変わるので、終わってから見せる。
  const materials = audioJobActive(job) ? 0 : (job.material_count ?? 0);
  return (
    <li>
      <span className="batch-source-name" title={name}>
        {name}
      </span>
      <span className="batch-source-state">{jobStatus(job)}</span>
      <span className="batch-history-links">
        {materials > 0 && (
          <Button
            type="button"
            variant="ghost"
            aria-expanded={open}
            aria-label={`${name}の素材 ${materials} 件を${open ? "隠す" : "表示"}`}
            onClick={() => setToggled(!open)}
          >
            {`素材 ${materials} 件を${open ? "隠す" : "表示"}`}
          </Button>
        )}
        <OrganizedAudioLinks organizationId={organizationId} job={job} />
        {(audioJobFailure(job)?.retryable || job.quota_wait_cancelled) && (
          <Button type="button" variant="ghost" disabled={busy} onClick={onRetry}>
            {job.quota_wait_cancelled ? "再開" : "再試行"}
          </Button>
        )}
      </span>
      {open && materials > 0 && (
        <SubmissionMaterials
          organizationId={organizationId}
          submissionId={submissionId}
          jobId={job.id}
          sourceName={name}
          onOpen={onOpenMaterial}
        />
      )}
    </li>
  );
}
