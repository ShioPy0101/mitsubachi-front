import { useMutation, useQuery } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";

import { canManageOrganization } from "../auth/permissions";
import { useAuth } from "../auth/useAuth";
import { Button } from "../components/Button";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { IconButton } from "../components/IconButton";
import { LoadingIndicator } from "../components/LoadingIndicator";
import { Modal } from "../components/Modal";
import { Pagination } from "../components/Pagination";
import { useToast } from "../components/ToastProvider";
import { selectedOrganizationIdFor } from "../drive/organizationSelection";
import {
  deleteTag,
  fetchTags,
  renameTag,
  tagKeys,
  tagSearchParams,
  useInvalidateTags,
  type Tag,
} from "./api";
import { useTagQuery } from "./useTagQuery";
import "./tags.css";

export function TagsPage() {
  const auth = useAuth();
  const organizationId = selectedOrganizationIdFor(useLocation().pathname, auth.user);
  if (organizationId === null) return <Navigate to="/" replace />;
  // 組織を切り替えたら、前の組織の検索語・ページ・編集中のタグを残さない。
  return (
    <TagList
      key={organizationId}
      organizationId={organizationId}
      canManage={canManageOrganization(auth.user, organizationId)}
    />
  );
}

// 組織のタグの一覧。タグは自動処理で作られるので、新規作成の入口は置かない。
function TagList({
  organizationId,
  canManage,
}: {
  organizationId: number;
  canManage: boolean;
}) {
  const search = useTagQuery("");
  const [position, setPosition] = useState({ query: "", page: 1 });
  // 検索語が変わったら、前の検索語でのページ番号は使わない。
  const page = position.query === search.query ? position.page : 1;
  const [perPage, setPerPage] = useState(50);
  const [editing, setEditing] = useState<{ tag: Tag; action: "rename" | "delete" }>();
  const input = { query: search.query, page, perPage };
  const tags = useQuery({
    queryKey: tagKeys.list(organizationId, input),
    queryFn: ({ signal }) => fetchTags(organizationId, input, signal),
    placeholderData: (previous) => previous,
  });
  const close = () => setEditing(undefined);

  return (
    <section className="tags-page" aria-labelledby="tags-title">
      <div className="page-header">
        <h1 id="tags-title">タグ</h1>
      </div>
      <label className="field tags-page-search">
        <span>タグ名で絞り込む</span>
        <input type="search" {...search.inputProps} />
      </label>
      {tags.isLoading ? (
        <LoadingIndicator label="タグを読み込んでいます" />
      ) : tags.isError ? (
        <ErrorState
          message="タグの一覧を取得できませんでした。"
          onRetry={() => void tags.refetch()}
        />
      ) : tags.data?.data.length === 0 ? (
        <EmptyState
          title={search.query ? "一致するタグはありません。" : "タグはまだありません。"}
          description={
            search.query
              ? undefined
              : "タグは、AI素材整理の自動タグ付与で作られます。使うには、システム管理者による設定が必要です。"
          }
        />
      ) : tags.data ? (
        <>
          <ul className="tags-page-list" aria-label="タグの一覧">
            {tags.data.data.map((tag) => (
              <li key={tag.id}>
                <Link
                  to={{
                    pathname: `/organizations/${organizationId}/drive`,
                    search: `?${tagSearchParams(tag)}`,
                  }}
                  title={tag.name}
                >
                  {tag.name}
                </Link>
                <span className="tags-page-count">{tag.file_count}件</span>
                {canManage && (
                  <span className="tags-page-actions">
                    <IconButton
                      label={`${tag.name}の名前を変更`}
                      onClick={() => setEditing({ tag, action: "rename" })}
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </IconButton>
                    <IconButton
                      label={`${tag.name}を削除`}
                      onClick={() => setEditing({ tag, action: "delete" })}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </IconButton>
                  </span>
                )}
              </li>
            ))}
          </ul>
          <Pagination
            meta={tags.data.meta}
            onPageChange={(next) => setPosition({ query: search.query, page: next })}
            onPerPageChange={(next) => {
              setPerPage(next);
              setPosition({ query: search.query, page: 1 });
            }}
          />
        </>
      ) : null}
      <Modal
        open={editing?.action === "rename"}
        title="タグの名前を変更"
        onClose={close}
      >
        {editing?.action === "rename" && (
          <RenameForm
            organizationId={organizationId}
            tag={editing.tag}
            onClose={close}
          />
        )}
      </Modal>
      <DeleteDialog
        organizationId={organizationId}
        tag={editing?.action === "delete" ? editing.tag : undefined}
        onClose={close}
      />
    </section>
  );
}

function RenameForm({
  organizationId,
  tag,
  onClose,
}: {
  organizationId: number;
  tag: Tag;
  onClose: () => void;
}) {
  const [name, setName] = useState(tag.name);
  const toast = useToast();
  const invalidate = useInvalidateTags(organizationId);
  const rename = useMutation({
    mutationFn: () => renameTag(organizationId, tag.id, name.trim()),
    onSuccess: async () => {
      await invalidate();
      toast.show({ tone: "success", message: "タグの名前を変更しました。" });
      onClose();
    },
  });
  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        rename.mutate();
      }}
    >
      <label className="field">
        <span>名前</span>
        <input
          value={name}
          maxLength={100}
          aria-invalid={rename.isError}
          aria-describedby={rename.isError ? "tag-rename-error" : undefined}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {rename.isError && (
        <p id="tag-rename-error" role="alert" className="field-error">
          {rename.error.message}
        </p>
      )}
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={onClose}>
          キャンセル
        </Button>
        <Button
          type="submit"
          loading={rename.isPending}
          disabled={!name.trim() || name.trim() === tag.name}
        >
          変更
        </Button>
      </div>
    </form>
  );
}

function DeleteDialog({
  organizationId,
  tag,
  onClose,
}: {
  organizationId: number;
  tag: Tag | undefined;
  onClose: () => void;
}) {
  const toast = useToast();
  const invalidate = useInvalidateTags(organizationId);
  const remove = useMutation({
    mutationFn: (id: number) => deleteTag(organizationId, id),
    onSuccess: async () => {
      await invalidate();
      toast.show({ tone: "success", message: "タグを削除しました。" });
      onClose();
    },
    onError: (error) => toast.show({ tone: "danger", message: error.message }),
  });
  return (
    <ConfirmDialog
      open={tag !== undefined}
      title="タグを削除"
      message={`「${tag?.name ?? ""}」を削除しますか？ ${tag?.file_count ?? 0}件のファイルから外れます。ファイルは削除されません。削除したタグは元に戻せず、AIも同じ名前では作り直しません。`}
      confirmLabel="削除"
      danger
      loading={remove.isPending}
      onConfirm={() => tag && remove.mutate(tag.id)}
      onClose={onClose}
    />
  );
}
