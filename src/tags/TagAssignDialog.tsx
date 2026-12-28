import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { DriveItem } from "../api/schemas";
import { Button } from "../components/Button";
import { LoadingIndicator } from "../components/LoadingIndicator";
import { useToast } from "../components/ToastProvider";
import { fetchTags, tagKeys, updateFileTags, useInvalidateTags } from "./api";
import { useTagQuery } from "./useTagQuery";
import "./tags.css";

type Choice = { id: number; name: string };

// 選んだファイルへの、既存タグの付与・解除。1件でも複数件でも同じ画面を使う。
export function TagAssignDialog({
  organizationId,
  items,
  onSaved,
  onClose,
}: {
  organizationId: number;
  items: DriveItem[];
  // 開いている画面の表示を合わせる。閉じる前に待つ。
  onSaved?: () => Promise<unknown>;
  onClose: () => void;
}) {
  const toast = useToast();
  const invalidate = useInvalidateTags(organizationId);
  const files = items.filter(({ item_type }) => item_type === "file");
  const folderCount = items.length - files.length;
  const search = useTagQuery("");
  // 変えたタグだけを持つ。触れていないタグは、一部のファイルにだけ付いた状態のまま残す。
  const [changes, setChanges] = useState<ReadonlyMap<number, boolean>>(new Map());

  const tags = useInfiniteQuery({
    queryKey: tagKeys.list(organizationId, { assign: true, query: search.query }),
    queryFn: ({ pageParam, signal }) =>
      fetchTags(
        organizationId,
        { query: search.query, page: pageParam, perPage: 50 },
        signal,
      ),
    initialPageParam: 1,
    getNextPageParam: ({ meta }) =>
      meta.current_page < meta.total_pages ? meta.current_page + 1 : undefined,
  });
  const attached = new Map<number, Choice & { count: number }>();
  for (const { tags: own = [] } of files)
    for (const { id, name } of own)
      attached.set(id, { id, name, count: (attached.get(id)?.count ?? 0) + 1 });
  const found = tags.data?.pages.flatMap(({ data }) => data) ?? [];
  // 検索していないときは、付いているタグを続きのページにあっても先頭に出し、外せるようにする。
  const choices: Choice[] = search.query
    ? found
    : [...attached.values(), ...found.filter(({ id }) => !attached.has(id))];

  const save = useMutation({
    mutationFn: () => {
      const chosen = (value: boolean) =>
        [...changes].filter(([, checked]) => checked === value).map(([id]) => id);
      return updateFileTags(organizationId, {
        itemIds: files.map(({ id }) => id),
        addTagIds: chosen(true),
        removeTagIds: chosen(false),
      });
    },
    onSuccess: async () => {
      await Promise.all([invalidate(), onSaved?.()]);
      toast.show({ tone: "success", message: "タグを更新しました。" });
      onClose();
    },
  });

  return (
    <form
      className="form-stack tag-assign"
      onSubmit={(event) => {
        event.preventDefault();
        if (changes.size > 0) save.mutate();
      }}
    >
      <p>
        {files.length === 1
          ? `「${files[0].name}」のタグを選びます。`
          : `${files.length}件のファイルのタグをまとめて選びます。`}
        {folderCount > 0 &&
          `フォルダー${folderCount}件にはタグを付けられないため、対象に含めません。`}
      </p>
      <label className="field">
        <span>タグを絞り込む</span>
        <input
          type="search"
          {...search.inputProps}
          // 絞り込みの途中の Enter で、選んだ内容を保存しない。
          onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
        />
      </label>
      {tags.isLoading ? (
        <LoadingIndicator label="タグを読み込んでいます" />
      ) : tags.isError && !tags.data ? (
        <p role="alert">
          タグを取得できませんでした。
          <Button type="button" variant="ghost" onClick={() => void tags.refetch()}>
            再試行
          </Button>
        </p>
      ) : choices.length === 0 ? (
        <p>{search.query ? "一致するタグはありません。" : "タグはまだありません。"}</p>
      ) : (
        <ul className="tag-assign-list" aria-label="タグ">
          {choices.map((tag) => {
            const count = attached.get(tag.id)?.count ?? 0;
            const changed = changes.get(tag.id);
            return (
              <li key={tag.id}>
                <TagCheckbox
                  name={tag.name}
                  checked={changed ?? count === files.length}
                  partial={changed === undefined && count > 0 && count < files.length}
                  onChange={(checked) =>
                    setChanges((current) => new Map(current).set(tag.id, checked))
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
      {tags.hasNextPage && (
        <Button
          type="button"
          variant="ghost"
          loading={tags.isFetchingNextPage}
          onClick={() => void tags.fetchNextPage()}
        >
          さらにタグを表示
        </Button>
      )}
      {save.isError && (
        <p role="alert" className="field-error">
          {save.error instanceof Error
            ? save.error.message
            : "タグを更新できませんでした。"}
        </p>
      )}
      <div className="modal-actions">
        <Button type="button" variant="secondary" onClick={onClose}>
          キャンセル
        </Button>
        <Button type="submit" loading={save.isPending} disabled={changes.size === 0}>
          保存
        </Button>
      </div>
    </form>
  );
}

function TagCheckbox({
  name,
  checked,
  partial,
  onChange,
}: {
  name: string;
  checked: boolean;
  partial: boolean;
  onChange: (checked: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = partial;
  }, [partial]);
  return (
    <label>
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{name}</span>
      {partial && <small>一部のファイル</small>}
    </label>
  );
}
