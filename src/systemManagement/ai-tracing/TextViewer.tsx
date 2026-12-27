import { useDeferredValue, useMemo, useState } from "react";
import { Button } from "../../components/Button";
import { number } from "./format";

// 数MBの応答を一度に描くとブラウザが止まるので、この文字数ずつに分けて出す。検索は全文を対象にする。
const WINDOW = 50_000;
const MAX_MATCHES = 10_000;

function findAll(text: string, term: string) {
  const found: number[] = [];
  if (!term) return found;
  const [haystack, needle] = [text.toLowerCase(), term.toLowerCase()];
  // 小文字にすると長さの変わる文字があるときは、位置がずれないよう、そのままの文字で探す。
  const [source, target] =
    haystack.length === text.length ? [haystack, needle] : [text, term];
  let at = source.indexOf(target);
  while (at >= 0 && found.length < MAX_MATCHES) {
    found.push(at);
    at = source.indexOf(target, at + target.length);
  }
  return found;
}

export function TextViewer({ text, label }: { text: string; label: string }) {
  const [term, setTerm] = useState("");
  const [current, setCurrent] = useState(0);
  const [page, setPage] = useState(0);
  const searched = useDeferredValue(term);
  const matches = useMemo(() => findAll(text, searched), [text, searched]);
  const pages = Math.max(1, Math.ceil(text.length / WINDOW));
  const start = page * WINDOW;
  const end = Math.min(start + WINDOW, text.length);

  const show = (index: number) => {
    const next = (index + matches.length) % matches.length;
    setCurrent(next);
    setPage(Math.floor(matches[next] / WINDOW));
  };
  const parts: React.ReactNode[] = [];
  let at = start;
  matches.forEach((match, index) => {
    if (match < start || match >= end) return;
    parts.push(text.slice(at, match));
    at = Math.min(match + searched.length, end);
    parts.push(
      <mark
        key={match}
        data-current={index === current || undefined}
        ref={
          index === current
            ? (element) => element?.scrollIntoView?.({ block: "nearest" })
            : undefined
        }
      >
        {text.slice(match, at)}
      </mark>,
    );
  });
  parts.push(text.slice(at, end));

  return (
    <div className="ai-trace-viewer">
      <form
        className="ai-trace-viewer-tools"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          if (matches.length) show(current + 1);
        }}
      >
        <label className="field">
          <span>{label}の中を検索</span>
          <input
            type="search"
            value={term}
            onChange={(event) => {
              setTerm(event.target.value);
              setCurrent(0);
            }}
          />
        </label>
        <Button type="submit" variant="secondary" disabled={!matches.length}>
          次を表示
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={!matches.length}
          onClick={() => show(current - 1)}
        >
          前を表示
        </Button>
        <span className="board-muted" role="status">
          {searched
            ? matches.length
              ? `${number(current + 1)} / ${number(matches.length)}件${matches.length === MAX_MATCHES ? "以上" : ""}`
              : "見つかりません"
            : ""}
        </span>
      </form>
      <pre tabIndex={0} aria-label={label}>
        {parts}
      </pre>
      {pages > 1 && (
        <div className="ai-trace-viewer-tools">
          <Button
            type="button"
            variant="ghost"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            前の部分
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={page >= pages - 1}
            onClick={() => setPage(page + 1)}
          >
            次の部分
          </Button>
          <span className="board-muted">
            {number(start + 1)}–{number(end)}文字目 / 全{number(text.length)}文字
          </span>
        </div>
      )}
    </div>
  );
}
