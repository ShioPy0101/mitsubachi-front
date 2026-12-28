import { useState } from "react";

import type { DriveItem } from "../api/schemas";
import { Modal } from "../components/Modal";
import { TagAssignDialog } from "../tags/TagAssignDialog";
import { normalizeAppError } from "../errors/appError";
import { isNameConflict } from "./driveItemFormat";
import { ExternalShareDialog } from "./ExternalShareDialog";
import { MoveDestinationDialog } from "./MoveDestinationDialog";
import { NameForm } from "./NameForm";
import type { DriveItemActions } from "./useDriveItemActions";

// useDriveItemActions で開いた操作のダイアログ。プレビューの上に重なるよう、プレビューの Modal の外に置く。
export function DriveItemActionDialogs({ actions }: { actions: DriveItemActions }) {
  const { action, close, createdShare, organizationId } = actions;
  return (
    <>
      <Modal open={action?.kind === "rename"} title="名前を変更" onClose={close}>
        {action?.kind === "rename" ? (
          <RenameForm key={action.item.id} item={action.item} actions={actions} />
        ) : null}
      </Modal>
      <Modal
        open={action?.kind === "externalShare"}
        title={
          createdShare?.share_url ? "公開リンクを作成しました" : "外部公開リンクを作成"
        }
        onClose={close}
      >
        {action?.kind === "externalShare" ? (
          <ExternalShareDialog
            items={action.items}
            createdShare={createdShare}
            loading={actions.share.isPending}
            submitError={actions.dialogError}
            regeneratingPassword={actions.regeneratePassword.isPending}
            onRegeneratePassword={(id) => {
              if (
                window.confirm(
                  "現在のパスワードは無効になります。新しいパスワードを再発行しますか？",
                )
              ) {
                actions.regeneratePassword.mutate(id);
              }
            }}
            onSubmit={(input) => actions.share.mutate(input)}
          />
        ) : null}
      </Modal>
      <Modal open={action?.kind === "tags"} title="タグを編集" onClose={close}>
        {action?.kind === "tags" && organizationId !== null ? (
          <TagAssignDialog
            organizationId={organizationId}
            items={action.items}
            onSaved={() => actions.tagsSaved(action.items.map(({ id }) => id))}
            onClose={close}
          />
        ) : null}
      </Modal>
      <Modal open={action?.kind === "move"} title="移動先を選択" onClose={close}>
        {action?.kind === "move" ? (
          <MoveDestinationDialog
            movingItems={action.items}
            destinationId={action.destinationId}
            destination={actions.destination.data ?? null}
            candidates={(actions.candidates.data ?? []).filter(
              (item) => item.item_type === "directory" && !item.deleted_at,
            )}
            loading={actions.candidates.isLoading || actions.destination.isLoading}
            error={actions.candidates.error ?? actions.destination.error}
            submitError={actions.dialogError}
            moving={actions.move.isPending}
            onRetry={() => {
              void actions.candidates.refetch();
              if (action.destinationId !== null) void actions.destination.refetch();
            }}
            onDestinationChange={actions.setMoveDestination}
            onMove={(parentId, targetName) =>
              actions.move.mutate({
                ids: action.items.map(({ id }) => id),
                parentId,
                targetName,
                source: "dialog",
              })
            }
          />
        ) : null}
      </Modal>
    </>
  );
}

function RenameForm({ item, actions }: { item: DriveItem; actions: DriveItemActions }) {
  const [name, setName] = useState(item.name);
  const { rename, organizationId } = actions;
  return (
    <NameForm
      value={name}
      submitLabel="変更"
      loading={rename.isPending}
      message={
        isNameConflict(rename.error)
          ? normalizeAppError(rename.error).message
          : undefined
      }
      messageTone="info"
      submitError={actions.dialogError}
      onChange={setName}
      onSubmit={(next) => {
        if (next !== item.name)
          rename.mutate({ organizationId, id: item.id, name: next });
      }}
    />
  );
}
