import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";

import { errorMessage } from "../../api/errors";
import { useAuth } from "../../auth/useAuth";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { formatDateTime } from "../../components/auditFormat";
import { audioJobFailure } from "../audioJobFailure";
import { quotaResumeLabel, type AudioJob } from "../audioJobs";
import { OrganizedAudioLinks } from "../OrganizedAudioLinks";
import {
  audioSubmissionKeys,
  fetchAudioSubmission,
  fetchAudioSubmissions,
  submissionActive,
  submissionRef,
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
  // 閲覧だけの利用者には渡さない。再試行や、素材の本文の編集を出さない。
  controller?: ReturnType<typeof useAudioOrganizing>;
}) {
  // 人が開閉した履歴だけを持つ。結果へすぐ飛べるよう、触っていなければ最新の1件を開いておく。
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [preview, setPreview] = useState<{ id: number; name: string } | null>(null);
  const titleId = useId();
  const loaded = query.data?.pages.flatMap(({ data }) => data) ?? [];
  // 完了の通知から開いた処理。古くて一覧にまだ無ければ、その1件だけを読んで先頭に出す。
  const requested = useSearchParams()[0].get("submission");
  const listed = loaded.some((submission) => submissionRef(submission) === requested);
  const { user } = useAuth();
  const linked = useQuery({
    queryKey: audioSubmissionKeys.detail(organizationId, user?.id, requested ?? ""),
    queryFn: ({ signal }) =>
      fetchAudioSubmission(organizationId, requested ?? "", signal),
    enabled: requested !== null && query.isSuccess && !listed,
  });
  const submissions = linked.data && !listed ? [linked.data, ...loaded] : loaded;
  const found = submissions.some(
    (submission) => submissionRef(submission) === requested,
  );
  const requestedRow = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (found) requestedRow.current?.scrollIntoView({ block: "start" });
  }, [found, requested]);
  return (
    <>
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
            {submissions.map((submission, index) => {
              const ref = submissionRef(submission);
              const open = toggled[ref] ?? (found ? ref === requested : index === 0);
              return (
                <li key={ref} ref={ref === requested ? requestedRow : undefined}>
                  <Disclosure
                    open={open}
                    onToggle={() =>
                      setToggled((before) => ({ ...before, [ref]: !open }))
                    }
                  >
                    <span className="batch-history-summary">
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
                      <span>{formatDateTime(submission.started_at)}</span>
                      {submission.started_by && (
                        <span className="batch-started-by">
                          {submission.started_by.name}
                        </span>
                      )}
                      <span className="batch-source-state">
                        {submission.completed_count} / {submission.source_count} 件完了
                        {submission.failed_count > 0 &&
                          `・失敗 ${submission.failed_count} 件`}
                        {/* 処理中は件数がまだ増えるので、終わってから出す。 */}
                        {!submissionActive(submission) &&
                          submission.material_count !== undefined &&
                          `・素材 ${submission.material_count} 件`}
                      </span>
                    </span>
                  </Disclosure>
                  {open && (
                    <SubmissionDetail
                      onOpenMaterial={setPreview}
                      organizationId={organizationId}
                      submissionRef={ref}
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
      {/* 履歴の一覧のスタイルを、プレビューと操作のダイアログの中の一覧に当てない。 */}
      <MaterialPreview
        organizationId={organizationId}
        material={preview}
        readOnly={!controller}
        onClose={() => setPreview(null)}
      />
    </>
  );
}

// 履歴と元音声の2階層で共通の開閉。行のどこを押しても開閉できるよう、見出し全体をボタンにする。
function Disclosure({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="batch-disclosure"
      aria-expanded={open}
      onClick={onToggle}
    >
      <ChevronRight size={16} aria-hidden="true" />
      {children}
    </button>
  );
}

export function jobStatus(job: AudioJob) {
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
  submissionRef: ref,
  controller,
  onOpenMaterial,
}: {
  organizationId: number;
  submissionRef: string;
  onOpenMaterial: OpenMaterial;
  controller?: ReturnType<typeof useAudioOrganizing>;
}) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: audioSubmissionKeys.detail(organizationId, user?.id, ref),
    queryFn: ({ signal }) => fetchAudioSubmission(organizationId, ref, signal),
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
  return (
    <ul className="batch-history-jobs">
      {query.data.jobs.map((job) => (
        <JobRow
          key={job.id}
          organizationId={organizationId}
          submissionRef={ref}
          job={job}
          // 録音が多い処理で素材を一斉に読まないよう、最初から開くのは1つだけのときに限る。
          initiallyOpen={query.data.jobs.length === 1}
          busy={!!controller?.busy}
          // ほかの人が始めた処理は、システム管理者でも閲覧だけができる。
          onRetry={
            controller && job.operable !== false
              ? () => controller.retry(job, { onSettled: () => void query.refetch() })
              : undefined
          }
          onOpenMaterial={onOpenMaterial}
        />
      ))}
    </ul>
  );
}

function JobRow({
  organizationId,
  submissionRef: ref,
  job,
  initiallyOpen,
  busy,
  onRetry,
  onOpenMaterial,
}: {
  organizationId: number;
  submissionRef: string;
  job: SubmissionJob;
  initiallyOpen: boolean;
  busy: boolean;
  onRetry?: () => void;
  onOpenMaterial: OpenMaterial;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const name = job.source_name ?? "音声";
  // 処理中は素材の名前や場所がまだ変わるので、終わってから見せる。
  const materials = audioJobActive(job) ? undefined : job.material_count;
  const heading = (
    <span className="batch-job-heading">
      <span className="batch-job-name">{name}</span>
      <span className="batch-source-state">
        {materials !== undefined && `素材 ${materials} 件・`}
        {jobStatus(job)}
      </span>
    </span>
  );
  return (
    <li>
      {materials ? (
        <Disclosure open={open} onToggle={() => setOpen(!open)}>
          {heading}
        </Disclosure>
      ) : (
        // 開くものが無いときは開閉を出さず、名前の位置だけを揃える。
        <div className="batch-disclosure">{heading}</div>
      )}
      <div className="batch-history-links">
        <OrganizedAudioLinks organizationId={organizationId} job={job} />
        {onRetry && (audioJobFailure(job)?.retryable || job.quota_wait_cancelled) && (
          <Button type="button" variant="ghost" disabled={busy} onClick={onRetry}>
            {job.quota_wait_cancelled ? "再開" : "再試行"}
          </Button>
        )}
      </div>
      {open && !!materials && (
        <SubmissionMaterials
          organizationId={organizationId}
          submissionRef={ref}
          jobId={job.id}
          sourceName={name}
          total={materials}
          onOpen={onOpenMaterial}
        />
      )}
    </li>
  );
}
