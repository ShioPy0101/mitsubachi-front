import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Music } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { errorMessage } from "../../api/errors";
import { useAuth } from "../../auth/useAuth";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { Modal } from "../../components/Modal";
import { useToast } from "../../components/ToastProvider";
import { driveKeys, fetchDriveItem } from "../../drive/api";
import { AudioFilePreview } from "../../drive/AudioFilePreview";
import { DriveItemActionDialogs } from "../../drive/DriveItemActionDialogs";
import { PreviewFileActions } from "../../drive/PreviewFileActions";
import { useDriveItemActions } from "../../drive/useDriveItemActions";
import { normalizeAppError } from "../../errors/appError";
import { tagSearchParams } from "../../tags/api";
import { isAudioItem } from "../audioJobs";
import {
  audioSubmissionKeys,
  fetchSubmissionMaterials,
  type SubmissionMaterial,
} from "../audioSubmissions";
import { formatAudioTime } from "../audioWaveform";

export type OpenMaterial = (material: { id: number; name: string }) => void;

// 1つの元音声から生成した素材。件数が多くても履歴を押し流さないよう、高さを決めて中でスクロールする。
export function SubmissionMaterials({
  organizationId,
  submissionRef,
  jobId,
  sourceName,
  total,
  onOpen,
}: {
  organizationId: number;
  submissionRef: string;
  jobId: number;
  sourceName: string;
  // このジョブで生成した件数（削除した分も含む）。一覧も削除した行を含むので、差が未表示の件数になる。
  total: number;
  onOpen: OpenMaterial;
}) {
  const { user } = useAuth();
  const query = useInfiniteQuery({
    queryKey: audioSubmissionKeys.materials(
      organizationId,
      user?.id,
      submissionRef,
      jobId,
    ),
    queryFn: ({ pageParam, signal }) =>
      fetchSubmissionMaterials(organizationId, submissionRef, jobId, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (page) => page.meta.next_after ?? undefined,
  });
  if (query.isPending) return <LoadingIndicator label="素材を読み込んでいます" />;
  if (!query.data)
    return (
      <ErrorState
        message={errorMessage(query.error)}
        onRetry={() => void query.refetch()}
      />
    );
  const materials = query.data.pages.flatMap(({ data }) => data);
  return (
    <div className="batch-materials">
      <ul aria-label={`${sourceName}から生成した素材`}>
        {materials.map((material) => (
          <MaterialRow key={material.id} material={material} onOpen={onOpen} />
        ))}
      </ul>
      {query.hasNextPage && (
        <Button
          type="button"
          variant="ghost"
          loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {`さらに表示（残り ${Math.max(1, total - materials.length)} 件）`}
        </Button>
      )}
      {query.isFetchNextPageError && (
        <p role="alert">続きを取得できませんでした。もう一度お試しください。</p>
      )}
    </div>
  );
}

const stateLabels: Record<SubmissionMaterial["state"], string | null> = {
  available: null,
  trashed: "ゴミ箱",
  deleted: "完全に削除済み",
  unavailable: "別の組織へ移動済み",
};

function MaterialRow({
  material: { drive_item_id: itemId, name, position, start_ms, end_ms, state },
  onOpen,
}: {
  material: SubmissionMaterial;
  onOpen: OpenMaterial;
}) {
  const label = name ?? `素材 ${position}`;
  return (
    <li>
      {state === "available" && itemId !== null ? (
        <button
          type="button"
          className="batch-material-name"
          title={label}
          onClick={() => onOpen({ id: itemId, name: label })}
        >
          <Music size={14} aria-hidden="true" />
          <span>{label}</span>
        </button>
      ) : (
        <span className="batch-material-name" title={label}>
          <span>{label}</span>
        </span>
      )}
      <span className="batch-source-state">
        {stateLabels[state] && `${stateLabels[state]}・`}
        {`${formatAudioTime(start_ms, 0)}〜${formatAudioTime(end_ms, 0)}`}
      </span>
    </li>
  );
}

// 続けて聞き比べられるよう、履歴を離れずにドライブと同じプレビューを重ねる。
export function MaterialPreview({
  organizationId,
  material,
  readOnly,
  onClose,
}: {
  organizationId: number;
  material: { id: number; name: string } | null;
  readOnly: boolean;
  onClose: () => void;
}) {
  const { user } = useAuth();
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const actions = useDriveItemActions({
    organizationId,
    reportError: (error, operation, safeDetails) => {
      const appError = normalizeAppError(error, {
        operation,
        page: "素材整理AI",
        safeDetails,
      });
      toast.show({ tone: appError.level, message: appError.message });
      if (appError.status === 401) void navigate("/sign-in");
      return appError;
    },
    // 履歴の素材一覧にもファイル名が出る。
    onChanged: () =>
      client.invalidateQueries({
        queryKey: audioSubmissionKeys.all(organizationId, user?.id),
      }),
  });
  const item = useQuery({
    queryKey: driveKeys.detail(organizationId, material?.id ?? 0),
    queryFn: () => fetchDriveItem(organizationId, material!.id),
    enabled: material !== null,
    retry: false,
  });
  return (
    <>
      <Modal
        open={material !== null}
        title={item.data?.name ?? material?.name ?? "プレビュー"}
        className="audio-file-preview-modal"
        onClose={onClose}
      >
        {material === null ? null : item.isError ? (
          // 一覧を開いた後に、削除や移動をされることがある。
          <p role="alert">
            この素材を開けません。削除または移動された可能性があります。
          </p>
        ) : item.data ? (
          <AudioFilePreview
            key={item.data.id}
            organizationId={organizationId}
            actor={user?.id}
            item={item.data}
            showAnalysis={isAudioItem(item.data)}
            readOnly={readOnly}
            renderActions={({ openDownload, pending }) => (
              <PreviewFileActions
                item={item.data}
                actions={actions}
                onDownload={openDownload}
                downloadPending={pending}
                onSelectTag={(tag) =>
                  void navigate(
                    `/organizations/${organizationId}/drive?${tagSearchParams(tag)}`,
                  )
                }
              />
            )}
          />
        ) : (
          <LoadingIndicator label="素材を読み込んでいます" />
        )}
      </Modal>
      <DriveItemActionDialogs actions={actions} />
    </>
  );
}
