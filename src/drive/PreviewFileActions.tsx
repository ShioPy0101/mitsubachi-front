import { Download, Move, Pencil, Share2, Tags } from "lucide-react";
import { useEffect } from "react";

import type { DriveItem } from "../api/schemas";
import { Button } from "../components/Button";
import { FormError } from "../components/FormError";
import { TagChips, type FileTag } from "../tags/TagChips";
import type { DriveItemActions } from "./useDriveItemActions";

// プレビューしているファイルの操作とタグ。操作のダイアログは DriveItemActionDialogs が出す。
export function PreviewFileActions({
  item,
  actions,
  onDownload,
  downloadPending = false,
  onSelectTag,
}: {
  item: DriveItem;
  actions: DriveItemActions;
  // ダウンロードの設定を開く。無ければ、ファイル全体をそのままダウンロードする。
  onDownload?: () => void;
  // 設定を開くファイルかどうかが、まだ分からない。
  downloadPending?: boolean;
  onSelectTag: (tag: FileTag) => void;
}) {
  const { resetFailure } = actions;
  // 一覧や前に開いたファイルでの失敗を、このファイルの失敗として見せない。
  useEffect(() => resetFailure(), [resetFailure, item.id]);
  const downloading = actions.downloadingItemId === item.id;
  return (
    <div className="preview-file-actions">
      <div
        className="preview-file-actions-buttons"
        role="group"
        aria-label="ファイルの操作"
      >
        <Button
          type="button"
          variant="secondary"
          loading={downloading}
          disabled={downloadPending || actions.downloadingItemId !== null}
          aria-label={onDownload ? undefined : "ファイル全体をダウンロード"}
          title={onDownload ? undefined : "ファイル全体をダウンロード"}
          onClick={onDownload ?? (() => void actions.download(item.id))}
        >
          {downloading ? null : <Download size={16} aria-hidden="true" />}
          ダウンロード
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => actions.openMove([item])}
        >
          <Move size={16} aria-hidden="true" />
          移動
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => actions.openExternalShare([item])}
        >
          <Share2 size={16} aria-hidden="true" />
          外部公開
        </Button>
        {actions.canEditTags ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => actions.openTags([item])}
          >
            <Tags size={16} aria-hidden="true" />
            タグを編集
          </Button>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          onClick={() => actions.openRename(item)}
        >
          <Pencil size={16} aria-hidden="true" />
          名前を変更
        </Button>
      </div>
      {actions.canEditTags && item.tags?.length ? (
        <div className="preview-tags" role="group" aria-label="タグ">
          <TagChips tags={item.tags} onSelect={onSelectTag} />
        </div>
      ) : null}
      <FormError message={actions.previewError} />
    </div>
  );
}
