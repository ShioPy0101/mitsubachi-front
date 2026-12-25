import { useQuery } from "@tanstack/react-query";

import { fetchTags, tagKeys, type Tag } from "./api";
import "./tags.css";

const SUGGESTIONS = 8;

// タグ検索の入力補完。候補を選ぶと、名前の部分一致ではなく、そのタグだけの検索になる。
export function TagSuggestions({
  organizationId,
  query,
  onSelect,
}: {
  organizationId: number;
  query: string;
  onSelect: (tag: Tag) => void;
}) {
  const input = { query, page: 1, perPage: SUGGESTIONS };
  const tags = useQuery({
    queryKey: tagKeys.list(organizationId, input),
    queryFn: ({ signal }) => fetchTags(organizationId, input, signal),
    // 入力のたびに候補が消えて、下の一覧が上下に動かないようにする。
    placeholderData: (previous) => previous,
  });
  if (tags.isError)
    return (
      <p className="tag-suggestions" role="alert">
        タグの候補を取得できませんでした。
      </p>
    );
  if (!tags.data) return null;
  return (
    <div className="tag-suggestions" role="group" aria-label="タグの候補">
      {tags.data.data.length === 0 ? (
        <span>{query ? "一致するタグはありません" : "タグはまだありません"}</span>
      ) : (
        tags.data.data.map((tag) => (
          <button
            key={tag.id}
            type="button"
            className="tag-chip"
            aria-label={`${tag.name}（${tag.file_count}件）`}
            onClick={() => onSelect(tag)}
          >
            <span>{tag.name}</span>
            <small aria-hidden="true">{tag.file_count}</small>
          </button>
        ))
      )}
    </div>
  );
}
