import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../api/errors";
import { Button } from "../components/Button";
import {
  fetchRevisions,
  revisionText,
  saveRevision,
  textDiff,
  type TranscriptRevisionState,
} from "./transcriptRevisions";

// 選んだ文章区間の本文をその場で直し、履歴（差分・復元）を見る。AI の本文と元の時刻はサーバーに残る。
export function SentenceRevisions({
  path,
  text,
  revision,
  onSaved,
}: {
  path: string;
  text: string;
  revision: number;
  onSaved: () => void;
}) {
  const client = useQueryClient();
  const [mode, setMode] = useState<"edit" | "history">();
  const [draft, setDraft] = useState(text);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const history = useQuery({
    queryKey: [path],
    queryFn: ({ signal }) => fetchRevisions(path, signal),
    enabled: mode === "history",
    retry: false,
  });
  const save = async (change: { text: string } | { restore: number }, base: number) => {
    setSaving(true);
    setError("");
    try {
      const state = await saveRevision(path, base, change);
      client.setQueryData([path], state);
      setMode(undefined);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const current = err.rawDetails?.current as TranscriptRevisionState | undefined;
        if (current) client.setQueryData([path], current);
        onSaved();
      }
      setError(err instanceof Error ? err.message : "本文を保存できませんでした。");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="audio-transcript-revisions">
      {mode === "edit" ? (
        <>
          <textarea
            aria-label="文章区間の本文"
            value={draft}
            rows={Math.min(8, Math.max(2, Math.ceil(draft.length / 40)))}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          <div className="audio-file-preview-split-actions">
            <Button
              type="button"
              loading={saving}
              disabled={!draft.trim() || draft === text}
              onClick={() => void save({ text: draft }, revision)}
            >
              保存
            </Button>
            <Button type="button" variant="ghost" onClick={() => setMode(undefined)}>
              キャンセル
            </Button>
          </div>
        </>
      ) : (
        <div className="audio-file-preview-split-actions">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setDraft(text);
              setError("");
              setMode("edit");
            }}
          >
            本文を修正
          </Button>
          <Button
            type="button"
            variant="ghost"
            aria-expanded={mode === "history"}
            onClick={() => setMode(mode === "history" ? undefined : "history")}
          >
            修正履歴
          </Button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {mode === "history" && (
        <>
          {history.isPending && <p role="status">修正履歴を読み込み中</p>}
          {history.isError && <p role="alert">修正履歴を取得できませんでした。</p>}
          {history.data && (
            <ol className="audio-transcript-history" aria-label="修正履歴">
              {[...history.data.revisions].reverse().map((entry) => (
                <li key={entry.number}>
                  <span className="audio-transcript-time">
                    {entry.number}. {entry.user?.name ?? "削除されたユーザー"}・
                    {new Date(entry.created_at).toLocaleString("ja-JP")}
                    {entry.restored_from !== null &&
                      `（${entry.restored_from === 0 ? "AIの出力" : entry.restored_from}に戻す）`}
                  </span>
                  <p>
                    {textDiff(revisionText(history.data, entry.parent), entry.text).map(
                      (part, index) =>
                        part.kind === "added" ? (
                          <ins key={index}>{part.text}</ins>
                        ) : part.kind === "removed" ? (
                          <del key={index}>{part.text}</del>
                        ) : (
                          <span key={index}>{part.text}</span>
                        ),
                    )}
                  </p>
                  {entry.number !== history.data.head && (
                    <div className="audio-file-preview-split-actions">
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={saving}
                        onClick={() =>
                          void save({ restore: entry.number }, history.data.head)
                        }
                      >
                        この版に戻す
                      </Button>
                    </div>
                  )}
                </li>
              ))}
              <li>
                <span className="audio-transcript-time">AIの出力</span>
                <p>{history.data.original.text}</p>
                {history.data.head !== 0 && (
                  <div className="audio-file-preview-split-actions">
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={saving}
                      onClick={() => void save({ restore: 0 }, history.data.head)}
                    >
                      この版に戻す
                    </Button>
                  </div>
                )}
              </li>
            </ol>
          )}
        </>
      )}
    </div>
  );
}
