import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import type { DriveItem } from "../api/schemas";
import type { AppError } from "../errors/appError";
import {
  createExternalShare,
  regenerateExternalSharePassword,
  type CreateExternalShareInput,
  type ExternalShare,
} from "../externalShares/api";
import { useToast } from "../components/ToastProvider";
import {
  bulkMove,
  downloadDriveItem,
  driveKeys,
  fetchDriveItem,
  fetchDriveItems,
  renameDriveItem,
} from "./api";
import { isNameConflict } from "./driveItemFormat";

type OpenAction =
  | { kind: "rename"; item: DriveItem }
  | { kind: "move"; items: DriveItem[]; destinationId: number | null }
  | { kind: "externalShare"; items: DriveItem[] }
  | { kind: "tags"; items: DriveItem[] };

type MoveInput = {
  ids: number[];
  parentId: number | null;
  targetName: string;
  source: "drag" | "dialog";
};

export type DriveItemActions = ReturnType<typeof useDriveItemActions>;

// ダウンロード・移動・外部公開・タグ・名前変更の状態と API 呼び出し。ファイル一覧とプレビューで同じものを使う。
// 開いている操作をプレビューの開閉と別に持ち、操作を終えてもプレビューが閉じないようにする。
export function useDriveItemActions({
  organizationId,
  reportError,
  clearError,
  onChanged,
  onMoved,
  onMoveSettled,
}: {
  organizationId: number | null;
  reportError: (
    error: unknown,
    operation: string,
    safeDetails?: Record<string, string | number | boolean | null | undefined>,
  ) => AppError;
  clearError?: () => void;
  // キャッシュの更新では届かない表示を合わせる。ダイアログを閉じる前に待つ。
  onChanged?: (ids: number[]) => Promise<unknown> | void;
  onMoved?: () => void;
  onMoveSettled?: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [action, setAction] = useState<OpenAction | null>(null);
  const [createdShare, setCreatedShare] = useState<ExternalShare | null>(null);
  const [downloadingItemId, setDownloadingItemId] = useState<number | null>(null);
  const [failure, setFailure] = useState<{
    kind: OpenAction["kind"] | "download";
    message: string;
  } | null>(null);

  const fail = (
    kind: NonNullable<typeof failure>["kind"],
    ...args: Parameters<typeof reportError>
  ) => setFailure({ kind, message: reportError(...args).message });
  const resetFailure = useCallback(() => setFailure(null), []);
  const clearFailure = () => {
    setFailure(null);
    clearError?.();
  };
  const open = useCallback((next: OpenAction) => {
    setFailure(null);
    setAction(next);
  }, []);
  const close = useCallback(() => {
    setAction(null);
    setCreatedShare(null);
    setFailure(null);
  }, []);

  // 検索結果・詳細・分割元の名前にも出るため、開いている一覧だけでなく組織のファイル全体を読み直す。
  const refresh = async (ids: number[]) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: driveKeys.all(organizationId) }),
      onChanged?.(ids),
    ]);
  };

  const rename = useMutation({
    mutationFn: renameDriveItem,
    onMutate: resetFailure,
    onSuccess: async (_item, { id }) => {
      await refresh([id]);
      close();
      clearFailure();
      toast.show({ tone: "success", message: "名前を変更しました。" });
    },
    onError: (error, { name }) => {
      // 名前の重複は障害ではないので、入力し直せるようダイアログの中だけで知らせる。
      if (isNameConflict(error) && action?.kind === "rename") return;
      fail("rename", error, "リネーム", {
        itemType: action?.kind === "rename" ? action.item.item_type : undefined,
        itemName: name,
      });
    },
  });

  const move = useMutation({
    mutationFn: ({ ids, parentId }: MoveInput) =>
      bulkMove(organizationId, ids, parentId),
    onMutate: resetFailure,
    onSuccess: async (response, { ids }) => {
      await refresh(ids);
      if (
        typeof response.organization_id === "number" &&
        response.organization_id !== organizationId
      ) {
        await queryClient.invalidateQueries({
          queryKey: driveKeys.all(response.organization_id),
        });
      }
      close();
      clearFailure();
      onMoved?.();
      toast.show({ tone: "success", message: "移動しました。" });
    },
    onError: (error, { source, ids, targetName }) =>
      fail(
        "move",
        error,
        `${ids.length > 1 ? "一括" : ""}${source === "drag" ? "ドラッグ" : ""}移動`,
        { targetFolder: targetName },
      ),
    onSettled: () => onMoveSettled?.(),
  });

  const share = useMutation({
    mutationFn: (input: Omit<CreateExternalShareInput, "organizationId">) =>
      createExternalShare({ ...input, organizationId }),
    onMutate: resetFailure,
    onSuccess: (created) => {
      setCreatedShare(created);
      clearFailure();
      toast.show({ tone: "success", message: "公開リンクを作成しました。" });
    },
    onError: (error) => fail("externalShare", error, "外部公開"),
  });

  const regeneratePassword = useMutation({
    mutationFn: (id: number) => regenerateExternalSharePassword({ id, organizationId }),
    onMutate: resetFailure,
    onSuccess: (updated) => {
      setCreatedShare((current) => (current ? { ...current, ...updated } : updated));
      clearFailure();
      toast.show({ tone: "success", message: "パスワードを再発行しました。" });
    },
    onError: (error) => fail("externalShare", error, "パスワード再発行"),
  });

  const destinationId = action?.kind === "move" ? action.destinationId : null;
  const destination = useQuery({
    queryKey: destinationId
      ? driveKeys.detail(organizationId, destinationId)
      : [...driveKeys.all(organizationId), "move-root"],
    queryFn: () =>
      destinationId
        ? fetchDriveItem(organizationId, destinationId)
        : Promise.resolve<DriveItem | null>(null),
    enabled: Boolean(destinationId),
  });
  const candidates = useQuery({
    queryKey: [...driveKeys.all(organizationId), "move-candidates", destinationId],
    queryFn: () => fetchDriveItems(organizationId, destinationId),
    enabled: action?.kind === "move",
  });

  return {
    organizationId,
    action,
    close,
    // 失敗は、その操作のダイアログが開いていればその中に、無ければプレビューに出す。
    dialogError: failure?.kind === action?.kind ? failure?.message : undefined,
    previewError: failure?.kind === action?.kind ? undefined : failure?.message,
    resetFailure,
    rename,
    move,
    share,
    createdShare,
    regeneratePassword,
    destination,
    candidates,
    downloadingItemId,
    // キャッシュは TagAssignDialog が無効にする。
    tagsSaved: async (ids: number[]) => onChanged?.(ids),
    // ドライブ直下（組織を選んでいない画面）のファイルには、タグの API が無い。
    canEditTags: organizationId !== null,
    download: async (id: number) => {
      if (downloadingItemId !== null) return;
      setDownloadingItemId(id);
      clearFailure();
      try {
        await downloadDriveItem(organizationId, id);
      } catch (error) {
        fail("download", error, "ダウンロード");
      } finally {
        setDownloadingItemId(null);
      }
    },
    openRename: (item: DriveItem) => {
      rename.reset();
      open({ kind: "rename", item });
    },
    openMove: (items: DriveItem[]) => {
      if (items.length === 0) return;
      open({ kind: "move", items, destinationId: items[0].parent_id ?? null });
    },
    setMoveDestination: (id: number | null) => {
      // 前に選んだ移動先での失敗を、新しい移動先の失敗として見せない。
      setFailure(null);
      setAction((current) =>
        current?.kind === "move" ? { ...current, destinationId: id } : current,
      );
    },
    openExternalShare: (items: DriveItem[]) => {
      if (items.length === 0) return;
      setCreatedShare(null);
      open({ kind: "externalShare", items });
    },
    openTags: (items: DriveItem[]) => open({ kind: "tags", items }),
  };
}
