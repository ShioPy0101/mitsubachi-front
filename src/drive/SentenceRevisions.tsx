import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, History, Pencil } from "lucide-react";
import { useContext, useLayoutEffect, useRef, useState } from "react";
import { formatAudioTime } from "../aiMaterials/audioWaveform";
import { ApiError } from "../api/errors";
import { AuthContext } from "../auth/AuthContext";
import { canUseSystemAdmin } from "../auth/permissions";
import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import type { TranscriptSpan } from "./AudioTranscriptPanel";
import {
  fetchRevisions,
  revisionText,
  saveRevision,
  textDiff,
  type TranscriptRevisionState,
} from "./transcriptRevisions";

// 文字起こしの 1 文。押すとその位置を再生し、右のアイコンで本文の編集と編集履歴（差分・復元）を開く。
// 文章だけのダウンロードはあまり使わないので、アイコンはその文章を選んでいる間だけ出す。
// AI の本文と元の時刻はサーバーに残る。
export function SentenceRow({
  entry,
  path,
  selected,
  playing,
  selectable,
  readOnly = false,
  onDownload,
  onSelect,
  onSaved,
}: {
  entry: TranscriptSpan;
  path: string;
  selected: boolean;
  playing: boolean;
  selectable: boolean;
  // 編集と復元を出さず、本文と編集履歴の閲覧だけにする。
  readOnly?: boolean;
  // この文章の音声だけをダウンロードする。切り出せない文章には渡さない。
  onDownload?: () => Promise<void>;
  onSelect: () => void;
  onSaved: () => void;
}) {
  const { text } = entry;
  const revision = entry.revision ?? 0;
  const client = useQueryClient();
  // 途中の出力（文章生成モデルの補正結果・生出力）を返すかは API が決める。ここでも確認するのは、編集履歴のキャッシュがログアウト後も残り、
  // 同じタブで続けてログインした別の利用者に見えるのを防ぐため。
  const showModelTexts = canUseSystemAdmin(useContext(AuthContext)?.user ?? null);
  const [mode, setMode] = useState<"edit" | "history">();
  const [draft, setDraft] = useState(text);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);
  // 本文の量に合わせてテキスト欄の高さを変える。
  useLayoutEffect(() => {
    const element = textarea.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight + element.offsetHeight - element.clientHeight}px`;
  }, [draft, mode]);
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
  const download = async () => {
    setDownloading(true);
    setError("");
    try {
      await onDownload?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "ダウンロードを準備できませんでした。",
      );
    } finally {
      setDownloading(false);
    }
  };
  const time = `${formatAudioTime(entry.start_ms, 1)} – ${formatAudioTime(entry.end_ms, 1)}`;

  const restoreButton = (number: number, head: number) =>
    !readOnly &&
    number !== head && (
      <div className="audio-transcript-history-actions">
        <Button
          type="button"
          variant="secondary"
          disabled={saving}
          onClick={() => void save({ restore: number }, head)}
        >
          この版に戻す
        </Button>
      </div>
    );

  return (
    <li data-selected={selected} data-playing={playing} data-open={mode !== undefined}>
      <div className="audio-transcript-sentence">
        {mode === "edit" && !readOnly ? (
          <div className="audio-transcript-revision-editor">
            <span className="audio-transcript-time">{time}</span>
            <textarea
              ref={textarea}
              aria-label={`${formatAudioTime(entry.start_ms, 1)}からの本文`}
              value={draft}
              rows={1}
              autoFocus
              onChange={(event) => setDraft(event.currentTarget.value)}
            />
            <div className="modal-actions">
              <Button type="button" variant="ghost" onClick={() => setMode(undefined)}>
                キャンセル
              </Button>
              <Button
                type="button"
                loading={saving}
                disabled={!draft.trim() || draft === text}
                onClick={() => void save({ text: draft }, revision)}
              >
                保存
              </Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="audio-transcript-sentence-text"
            aria-pressed={selected}
            disabled={!selectable}
            onClick={onSelect}
          >
            <span className="audio-transcript-time">
              {time}
              {!!revision && "・編集済み"}
            </span>
            <span>{text}</span>
          </button>
        )}
        <div className="audio-transcript-sentence-tools">
          {selected && onDownload && (
            <IconButton
              label="この文章をダウンロード"
              disabled={downloading}
              onClick={() => void download()}
            >
              <Download size={16} aria-hidden="true" />
            </IconButton>
          )}
          {!readOnly && (
            <IconButton
              label="編集"
              aria-pressed={mode === "edit"}
              onClick={() => {
                if (mode === "edit") return setMode(undefined);
                setDraft(text);
                setError("");
                setMode("edit");
              }}
            >
              <Pencil size={16} aria-hidden="true" />
            </IconButton>
          )}
          <IconButton
            label="編集履歴"
            aria-pressed={mode === "history"}
            onClick={() => setMode(mode === "history" ? undefined : "history")}
          >
            <History size={16} aria-hidden="true" />
          </IconButton>
        </div>
      </div>
      {error && (
        <p role="alert" className="audio-transcript-revision-error">
          {error}
        </p>
      )}
      {mode === "history" && (
        <div className="audio-transcript-revisions">
          {history.isPending && <p role="status">編集履歴を読み込み中</p>}
          {history.isError && <p role="alert">編集履歴を取得できませんでした。</p>}
          {history.data && (
            <ol className="audio-transcript-history" aria-label="編集履歴">
              {[...history.data.revisions].reverse().map((entry) => (
                <li key={entry.number}>
                  <div className="audio-transcript-history-meta">
                    <span className="audio-transcript-history-badge">
                      第{entry.number}版
                    </span>
                    {entry.number === history.data.head && (
                      <span
                        className="audio-transcript-history-badge"
                        data-current="true"
                      >
                        現在の版
                      </span>
                    )}
                    <span>{entry.user?.name ?? "削除されたユーザー"}</span>
                    <time dateTime={entry.created_at}>
                      {new Date(entry.created_at).toLocaleString("ja-JP")}
                    </time>
                    {entry.restored_from !== null && (
                      <span>
                        {entry.restored_from === 0
                          ? "AIの初期出力に戻した"
                          : `第${entry.restored_from}版に戻した`}
                      </span>
                    )}
                  </div>
                  <p className="audio-transcript-diff">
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
                  {restoreButton(entry.number, history.data.head)}
                </li>
              ))}
              <li>
                <div className="audio-transcript-history-meta">
                  <span className="audio-transcript-history-badge" data-origin="ai">
                    AIの初期出力
                  </span>
                  {history.data.head === 0 && (
                    <span
                      className="audio-transcript-history-badge"
                      data-current="true"
                    >
                      現在の版
                    </span>
                  )}
                </div>
                <p className="audio-transcript-diff">{history.data.original.text}</p>
                {restoreButton(0, history.data.head)}
              </li>
              {showModelTexts &&
                [
                  ["文章生成モデルの補正結果", history.data.text_model_text],
                  ["文字起こしモデルの生出力", history.data.raw_text],
                ].map(
                  ([label, output]) =>
                    output && (
                      <li key={label}>
                        <div className="audio-transcript-history-meta">
                          <span
                            className="audio-transcript-history-badge"
                            data-origin="ai"
                          >
                            {label}
                          </span>
                          <span>閲覧専用</span>
                        </div>
                        <p className="audio-transcript-diff">{output}</p>
                      </li>
                    ),
                )}
            </ol>
          )}
        </div>
      )}
    </li>
  );
}
