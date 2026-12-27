import { useInfiniteQuery } from "@tanstack/react-query";
import { useId } from "react";

import { errorMessage } from "../../api/errors";
import { useAuth } from "../../auth/useAuth";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { formatDateTime } from "../../components/auditFormat";
import { fetchOrganizationAudioJobs } from "../audioJobs";
import { OrganizedAudioLinks } from "../OrganizedAudioLinks";
import { audioJobActive } from "../useAudioOrganizing";
import { jobStatus } from "./SubmissionHistory";

// ドライブから始めた処理のうち、組織の全員の分。ドライブの進捗には本人の処理しか出ないので、
// システム管理者がほかのメンバーの処理を確かめるために使う。操作は出さない。
export function DriveJobHistory({ organizationId }: { organizationId: number }) {
  const { user } = useAuth();
  const titleId = useId();
  const query = useInfiniteQuery({
    queryKey: ["organization-audio-jobs", organizationId, user?.id, "drive"],
    queryFn: ({ pageParam, signal }) =>
      fetchOrganizationAudioJobs(organizationId, "drive", pageParam, signal),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.meta?.next_before ?? undefined,
    refetchInterval: ({ state }) =>
      state.data?.pages.some(({ data }) => data.some(audioJobActive)) ? 5000 : false,
  });
  const jobs = query.data?.pages.flatMap(({ data }) => data) ?? [];
  return (
    <section className="batch-history" aria-labelledby={titleId}>
      <h2 id={titleId}>ドライブから始めた処理</h2>
      {query.isPending ? (
        <LoadingIndicator label="ドライブから始めた処理を読み込んでいます" />
      ) : query.isError && !query.data ? (
        <ErrorState
          message={errorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      ) : jobs.length === 0 ? (
        <p>ドライブから始めた処理はありません。</p>
      ) : (
        <ul>
          {jobs.map((job) => (
            <li key={job.id}>
              <div className="batch-disclosure">
                <span className="batch-job-heading">
                  <span className="batch-job-name">{job.source_name ?? "音声"}</span>
                  <span className="batch-source-state">
                    {[
                      job.started_at && formatDateTime(job.started_at),
                      job.started_by?.name,
                      jobStatus(job),
                    ]
                      .filter(Boolean)
                      .join("・")}
                  </span>
                </span>
              </div>
              <div className="batch-history-links">
                <OrganizedAudioLinks organizationId={organizationId} job={job} />
              </div>
            </li>
          ))}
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
