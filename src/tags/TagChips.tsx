import { Sparkles } from "lucide-react";

import type { DriveItem } from "../api/schemas";
import "./tags.css";

export type FileTag = NonNullable<DriveItem["tags"]>[number];

// ファイルに付いているタグ。選ぶと、そのタグの検索に切り替える。
export function TagChips({
  tags,
  max = Infinity,
  onSelect,
}: {
  tags: FileTag[] | undefined;
  max?: number;
  onSelect: (tag: FileTag) => void;
}) {
  if (!tags?.length) return null;
  const hidden = tags.slice(max);
  return (
    // 一覧の行は全体が「開く」ボタンとドラッグの対象。行に渡さないのはタグのボタンだけにする。
    // この要素は行の幅いっぱいに広がるので、ここに data-no-drag を付けると、タグの右の余白まで反応しなくなる。
    <span className="tag-chips">
      {tags.slice(0, max).map((tag) => (
        <button
          key={tag.id}
          type="button"
          className="tag-chip"
          data-no-drag
          title={
            tag.source === "automatic" ? `${tag.name}（AIが付けたタグ）` : tag.name
          }
          aria-label={`タグ「${tag.name}」で検索${
            tag.source === "automatic" ? "（AIが付けたタグ）" : ""
          }`}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(tag);
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {tag.source === "automatic" && <Sparkles size={12} aria-hidden="true" />}
          <span>{tag.name}</span>
        </button>
      ))}
      {hidden.length > 0 && (
        <span
          className="tag-chip-more"
          title={hidden.map(({ name }) => name).join("、")}
        >
          <span aria-hidden="true">+{hidden.length}</span>
          <span className="visually-hidden">ほか{hidden.length}件のタグ</span>
        </span>
      )}
    </span>
  );
}
