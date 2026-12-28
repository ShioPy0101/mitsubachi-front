import { ChevronUp } from "lucide-react";
import { useState } from "react";

import type { DriveItem } from "../api/schemas";
import { Button } from "../components/Button";
import { ErrorState } from "../components/ErrorState";
import { FormError } from "../components/FormError";
import { FileTypeIcon } from "../components/FileTypeIcon";
import { LoadingIndicator } from "../components/LoadingIndicator";
import { errorMessage } from "./driveItemFormat";

type Breadcrumb = NonNullable<DriveItem["breadcrumbs"]>[number];

export function MoveDestinationDialog({
  movingItems,
  destinationId,
  destination,
  candidates,
  loading,
  error,
  submitError,
  moving,
  onRetry,
  onDestinationChange,
  onMove,
}: {
  movingItems: DriveItem[];
  destinationId: number | null;
  destination: DriveItem | null;
  candidates: DriveItem[];
  loading: boolean;
  // 移動先の候補を読めなかったとき。
  error: unknown;
  submitError?: string;
  moving: boolean;
  onRetry: () => void;
  onDestinationChange: (id: number | null) => void;
  onMove: (id: number | null, name: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const breadcrumbs = destination?.breadcrumbs ?? [{ id: null, name: "ドライブ" }];
  const disabledReason = moveDestinationDisabledReason(
    movingItems,
    destinationId,
    breadcrumbs,
  );
  const filteredCandidates = candidates.filter((candidate) =>
    candidate.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()),
  );
  const parentCrumb = breadcrumbs.at(-2);
  const destinationName = destination?.name ?? "ドライブ";

  return (
    <div className="move-dialog" data-no-drag>
      <p className="move-dialog-summary">{movingItems.length}件の項目を移動</p>
      <nav className="move-breadcrumbs" aria-label="移動先">
        {breadcrumbs.map((crumb, index) => {
          const current = index === breadcrumbs.length - 1;
          return (
            <span key={crumb.id ?? "root"}>
              {index > 0 ? <span aria-hidden="true">/</span> : null}
              <button
                type="button"
                data-no-drag
                disabled={current}
                aria-current={current ? "page" : undefined}
                onClick={() => onDestinationChange(crumb.id)}
              >
                {crumb.name}
              </button>
            </span>
          );
        })}
      </nav>
      <div className="move-dialog-controls">
        <Button
          type="button"
          variant="secondary"
          disabled={destinationId === null}
          onClick={() => onDestinationChange(parentCrumb?.id ?? null)}
        >
          <ChevronUp size={16} aria-hidden="true" />
          一つ上へ
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDestinationChange(null)}>
          ドライブへ
        </Button>
      </div>
      <label className="field">
        <span>ディレクトリ名検索</span>
        <input
          data-no-drag
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="移動先フォルダを絞り込み"
        />
      </label>
      {error ? (
        <ErrorState message={errorMessage(error)} onRetry={onRetry} />
      ) : (
        <ul className="move-candidate-list" aria-busy={loading}>
          {loading ? <LoadingIndicator label="移動先を読み込んでいます" /> : null}
          {!loading && filteredCandidates.length === 0 ? (
            <p className="move-empty">直下に移動先候補のフォルダはありません。</p>
          ) : null}
          {filteredCandidates.map((candidate) => {
            const reason = moveDestinationDisabledReason(movingItems, candidate.id, [
              ...breadcrumbs,
              { id: candidate.id, name: candidate.name },
            ]);
            return (
              <li key={candidate.id}>
                <button
                  type="button"
                  className="move-candidate"
                  data-no-drag
                  disabled={Boolean(reason)}
                  title={reason ?? `${candidate.name}を開く`}
                  onClick={() => onDestinationChange(candidate.id)}
                >
                  <FileTypeIcon item={candidate} />
                  <span>{candidate.name}</span>
                  {reason ? <small>{reason}</small> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {disabledReason ? (
        <p className="form-message form-message-warn">{disabledReason}</p>
      ) : null}
      <FormError message={submitError} />
      <div className="modal-actions">
        <Button
          type="button"
          loading={moving}
          disabled={Boolean(disabledReason)}
          onClick={() => onMove(destinationId, destinationName)}
        >
          ここに移動
        </Button>
      </div>
    </div>
  );
}

function moveDestinationDisabledReason(
  movingItems: DriveItem[],
  destinationId: number | null,
  destinationBreadcrumbs: Breadcrumb[],
) {
  if (movingItems.some((item) => item.id === destinationId)) {
    return "移動対象自身へは移動できません。";
  }
  if (movingItems.every((item) => (item.parent_id ?? null) === destinationId)) {
    return "現在と同じ場所です。";
  }

  const movingDirectoryIds = new Set(
    movingItems.filter((item) => item.item_type === "directory").map((item) => item.id),
  );
  if (
    destinationId !== null &&
    destinationBreadcrumbs.some(
      (crumb) => crumb.id !== null && movingDirectoryIds.has(crumb.id),
    )
  ) {
    return "フォルダーを自身の配下へは移動できません。";
  }

  return null;
}
