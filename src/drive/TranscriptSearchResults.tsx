import { Play } from "lucide-react";
import { useState } from "react";
import { formatAudioTime } from "../aiMaterials/audioWaveform";
import type { DriveItem } from "../api/schemas";
import { Button } from "../components/Button";
import { FileTypeIcon } from "../components/FileTypeIcon";
import {
  highlightParts,
  useRemainingMatches,
  type TranscriptMatch,
  type TranscriptResult,
} from "./transcriptSearch";

type Actions = {
  onOpen: (item: DriveItem, startMs?: number) => void;
  onOpenFolder: (folderId: number | null) => void;
};

// 文字起こしの検索結果。ファイルごとに、一致した文章を録音の順に並べる。
export function TranscriptSearchResults({
  organizationId,
  query,
  results,
  hasMore,
  loadingMore,
  loadMoreFailed,
  onLoadMore,
  ...actions
}: Actions & {
  organizationId: number;
  query: string;
  results: TranscriptResult[];
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreFailed: boolean;
  onLoadMore: () => void;
}) {
  return (
    <section aria-label="文字起こしの検索結果">
      <ul className="transcript-results">
        {results.map((result) => (
          <ResultFile
            // 検索語が変わったら、開いていた続きの一致箇所を閉じる。
            key={`${result.file.id}:${query}`}
            organizationId={organizationId}
            query={query}
            result={result}
            {...actions}
          />
        ))}
      </ul>
      {hasMore && (
        <div className="transcript-results-more">
          <Button
            type="button"
            variant="secondary"
            loading={loadingMore}
            onClick={onLoadMore}
          >
            さらにファイルを表示
          </Button>
          {loadMoreFailed && (
            <p role="alert">続きを取得できませんでした。もう一度お試しください。</p>
          )}
        </div>
      )}
    </section>
  );
}

function ResultFile({
  organizationId,
  query,
  result,
  onOpen,
  onOpenFolder,
}: Actions & { organizationId: number; query: string; result: TranscriptResult }) {
  const { file, match_count: count } = result;
  const [expanded, setExpanded] = useState(false);
  const rest = useRemainingMatches(organizationId, file.id, query, expanded);
  const matches = expanded
    ? [...result.matches, ...(rest.data?.pages.flatMap(({ data }) => data) ?? [])]
    : result.matches;
  const hasRest = rest.data ? rest.hasNextPage : count > result.matches.length;
  const name = file.extension ? `${file.name}.${file.extension}` : file.name;

  return (
    <li>
      <div className="transcript-result-file">
        <FileTypeIcon item={file} />
        <div>
          <button
            type="button"
            className="transcript-result-name"
            title={name}
            onClick={() => onOpen(file)}
          >
            {name}
          </button>
          <button
            type="button"
            className="file-location"
            onClick={() => onOpenFolder(file.parent_id ?? null)}
          >
            場所: {file.parent_name ?? "共有ドライブ"}
          </button>
        </div>
        <span className="transcript-result-count">{count}件</span>
      </div>
      <ul className="transcript-matches" aria-label={`${name}の一致箇所`}>
        {matches.map((match, index) => (
          <Match
            key={index}
            match={match}
            query={query}
            onPlay={() => onOpen(file, match.start_ms)}
          />
        ))}
      </ul>
      {hasRest && (
        <Button
          type="button"
          variant="ghost"
          className="transcript-matches-more"
          loading={rest.isFetching}
          aria-label={`${name}の残り${count - matches.length}件を表示`}
          onClick={() => {
            // 最初の 1 回は enabled にするだけで読み込まれる。失敗後と続きのページは明示して読む。
            if (!expanded) setExpanded(true);
            else if (rest.data) void rest.fetchNextPage();
            else void rest.refetch();
          }}
        >
          残り{count - matches.length}件を表示
        </Button>
      )}
      {rest.isError && (
        <p role="alert" className="transcript-matches-error">
          残りの一致箇所を取得できませんでした。もう一度お試しください。
        </p>
      )}
    </li>
  );
}

function Match({
  match,
  query,
  onPlay,
}: {
  match: TranscriptMatch;
  query: string;
  onPlay: () => void;
}) {
  const time = `${match.precise ? "" : "約"}${formatAudioTime(match.start_ms, 0)}`;
  return (
    <li>
      <Button
        type="button"
        variant="ghost"
        className="transcript-match-play"
        aria-label={`${time}から再生`}
        title={
          match.precise ? undefined : "正確な時刻が無いため、前後にずれることがあります"
        }
        onClick={onPlay}
      >
        <Play size={14} aria-hidden="true" />
        {time}
      </Button>
      <p>
        {highlightParts(match.text, query).map((part, index) =>
          part.match ? <mark key={index}>{part.text}</mark> : part.text,
        )}
      </p>
    </li>
  );
}
