import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiRequest, apiUrl } from "../api/client";
import { Button } from "../components/Button";
import { formatAudioTime } from "../aiMaterials/audioWaveform";
import {
  paddedDuration,
  transcriptPath,
  type MaterialSelection,
} from "./materialSelection";
import { SentenceRevisions } from "./SentenceRevisions";
import { revisionsPath } from "./transcriptRevisions";

export type TranscriptSpan = {
  id: number;
  start_ms: number;
  end_ms: number;
  source_ranges: [number, number][];
  text: string;
  downloadable: boolean;
  // 人が直した本文のリビジョン（0 は AI の本文のまま）。文章区間だけが持つ。
  revision?: number;
};

type Material = TranscriptSpan & {
  title?: string;
  summary?: string;
  sentences: TranscriptSpan[];
};
export type TranscriptRun = {
  id: number;
  created_at: string;
  duration_ms: number | null;
  source_verified: boolean;
  needs_retranscription: boolean;
};
type MaterialPage = {
  materials: Material[];
  sentences?: TranscriptSpan[];
  next_page: number | null;
  transcription?: string;
  summary?: string;
};

export function AudioTranscriptPanel({
  organizationId,
  itemId,
  actor,
  timeMs,
  onSelect,
  fallback,
  selection,
  gainDb = 0,
  onRunChange,
}: {
  organizationId: number | null;
  itemId: number;
  actor?: number;
  timeMs: number;
  onSelect: (span: TranscriptSpan | undefined) => void;
  fallback?: React.ReactNode;
  // ダウンロードする素材区間の選択（波形の上の選択と同じ状態）。
  selection?: MaterialSelection;
  // 再生画面の「音量を自動調整」の倍率（dB）。ダウンロードにも同じ値を掛ける。0 は元の音量、負は小さくする。
  gainDb?: number;
  onRunChange?: (run: TranscriptRun | undefined) => void;
}) {
  const path = transcriptPath(organizationId, itemId);
  const client = useQueryClient();
  const [runId, setRunId] = useState<number>();
  const [page, setPage] = useState(1);
  const [material, setMaterial] = useState<Material>();
  const [sentence, setSentence] = useState<TranscriptSpan>();
  const [before, setBefore] = useState(1);
  const [after, setAfter] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const runs = useQuery({
    queryKey: [path, actor],
    queryFn: ({ signal }) => apiRequest<{ data: TranscriptRun[] }>(path, { signal }),
    enabled: organizationId !== null,
    retry: false,
  });
  const run = runs.data?.data.find((entry) => entry.id === runId) ?? runs.data?.data[0];
  useEffect(() => onRunChange?.(run), [run, onRunChange]);
  const rows = useQuery({
    queryKey: [path, actor, run?.id, page, "materials"],
    queryFn: ({ signal }) =>
      apiRequest<{ data: MaterialPage }>(
        `${path}/${run?.id}/spans?view=materials&page=${page}`,
        { signal },
      ),
    enabled: !!run,
    retry: false,
  });
  if (!run) return runs.isPending ? null : (fallback ?? null);
  const data = rows.data?.data;
  const active = sentence ?? material;
  // 本文を直した後に読み直した一覧から、選んでいる素材区間の文章区間を引く。
  const visibleSentences =
    (material && data?.materials.find(({ id }) => id === material.id))?.sentences ??
    material?.sentences ??
    data?.sentences ??
    [];
  const ranges = selection?.ranges;
  const chosen = ranges?.filter(({ id }) => selection?.selectedIds.includes(id)) ?? [];
  const select = (next?: Material) => {
    setMaterial(next);
    setSentence(undefined);
    onSelect(next);
  };
  const download = async (
    spans: { id: number }[],
    selection: "materials" | "sentences",
    beforeMs = 0,
    afterMs = 0,
  ) => {
    setExporting(true);
    setExportError("");
    try {
      const reply = await apiRequest<{ data: { token: string } }>(
        `${path}/${run.id}/exports`,
        {
          method: "POST",
          body: {
            span_ids: spans.map(({ id }) => id),
            selection,
            before_ms: beforeMs,
            after_ms: afterMs,
            ...(gainDb !== 0 ? { gain_db: gainDb } : {}),
          },
        },
      );
      const link = document.createElement("a");
      link.href = apiUrl(
        `${path.replace(/\/audio_transcripts$/, "")}/audio_exports/${reply.data.token}/download`,
      );
      link.download = "";
      document.body.append(link);
      link.click();
      link.remove();
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "ダウンロードを準備できませんでした。",
      );
    } finally {
      setExporting(false);
    }
  };
  const paddingValid = [before, after].every(
    (seconds) => Number.isFinite(seconds) && seconds >= 0 && seconds <= 30,
  );
  const total = paddedDuration(
    chosen,
    Math.round(before * 1000),
    Math.round(after * 1000),
    run.duration_ms ?? 0,
  );
  const pageControls = (
    <div className="audio-file-preview-split-actions">
      {page > 1 && (
        <Button type="button" variant="secondary" onClick={() => setPage(page - 1)}>
          前の区間
        </Button>
      )}
      {data?.next_page && (
        <Button type="button" variant="secondary" onClick={() => setPage(page + 1)}>
          次の区間
        </Button>
      )}
    </div>
  );
  return (
    <section className="audio-transcript-panel" aria-label="音声解析結果">
      <div className="audio-file-preview-split-actions">
        <strong>音声解析結果</strong>
        {runs.data && runs.data.data.length > 1 && (
          <label>
            認識履歴{" "}
            <select
              value={run.id}
              onChange={(event) => {
                setRunId(Number(event.currentTarget.value));
                setPage(1);
                select();
              }}
            >
              {runs.data.data.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {new Date(entry.created_at).toLocaleString("ja-JP")}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button
          type="button"
          variant="secondary"
          disabled={!active?.downloadable || exporting}
          onClick={() =>
            active && void download([active], sentence ? "sentences" : "materials")
          }
        >
          選択区間をダウンロード
        </Button>
        {run.source_verified && ranges && ranges.length > 0 && (
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                selection?.setSelected(
                  ranges.map(({ id }) => id),
                  true,
                )
              }
            >
              全選択
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                selection?.setSelected(
                  ranges.map(({ id }) => id),
                  false,
                )
              }
            >
              全解除
            </Button>
            <label>
              前の余白（秒）{" "}
              <input
                type="number"
                min={0}
                max={30}
                step={0.1}
                value={before}
                onChange={(event) => setBefore(event.currentTarget.valueAsNumber)}
              />
            </label>
            <label>
              後の余白（秒）{" "}
              <input
                type="number"
                min={0}
                max={30}
                step={0.1}
                value={after}
                onChange={(event) => setAfter(event.currentTarget.valueAsNumber)}
              />
            </label>
            <Button
              type="button"
              disabled={!chosen.length || !paddingValid || exporting}
              onClick={() =>
                void download(
                  chosen,
                  "materials",
                  Math.round(before * 1000),
                  Math.round(after * 1000),
                )
              }
            >
              素材区間をダウンロード
            </Button>
            <span>
              {chosen.length}/{ranges.length}区間・合計{" "}
              {paddingValid ? formatAudioTime(total, 1) : "—"}
            </span>
          </>
        )}
      </div>
      {run.needs_retranscription && (
        <p role="status">一部の時刻情報または元音声の確認情報がありません。</p>
      )}
      {rows.isPending && <p role="status">解析結果を読み込み中</p>}
      {rows.isError && <p role="alert">解析結果を取得できませんでした。</p>}
      <div className="audio-transcript-layout">
        <div className="audio-transcript-sidebar">
          <Button
            type="button"
            variant="ghost"
            aria-pressed={!material && !sentence}
            onClick={() => select()}
          >
            音声全体
          </Button>
          <ul className="audio-transcript-list" aria-label="素材区間">
            {data?.materials.map((entry) => (
              <li
                key={entry.id}
                data-playing={timeMs >= entry.start_ms && timeMs < entry.end_ms}
              >
                {selection?.ranges && (
                  <input
                    type="checkbox"
                    aria-label={`${formatAudioTime(entry.start_ms, 1)}からの素材区間をダウンロードする`}
                    checked={entry.downloadable && selection.isSelected(entry.id)}
                    disabled={!entry.downloadable}
                    onChange={(event) =>
                      selection.setSelected([entry.id], event.currentTarget.checked)
                    }
                  />
                )}
                <button
                  type="button"
                  aria-pressed={material?.id === entry.id}
                  disabled={!run.source_verified}
                  onClick={() => select(entry)}
                >
                  <span className="audio-transcript-time">
                    {formatAudioTime(entry.start_ms, 1)} –{" "}
                    {formatAudioTime(entry.end_ms, 1)}
                  </span>
                  <span>{entry.title || entry.text.slice(0, 100)}</span>
                </button>
              </li>
            ))}
          </ul>
          {pageControls}
        </div>
        <div className="audio-transcript-content">
          <h4>{material ? "素材区間のサマリー" : "全体サマリー"}</h4>
          <p>
            {(material ? material.summary : data?.summary) ||
              "サマリーは保存されていません。"}
          </p>
          {visibleSentences.length === 0 && (
            // 文章区間の無い結果（語の時刻を持たない以前の解析）だけ、本文をここに出す。
            <>
              <h4>文字起こし</h4>
              <p className="audio-transcript-text">
                {material?.text || data?.transcription || "文字起こしはありません。"}
              </p>
            </>
          )}
          {visibleSentences.length > 0 && (
            <>
              <h4 className="audio-transcript-sticky">文章区間</h4>
              <ul className="audio-transcript-list audio-transcript-sentences">
                {visibleSentences.map((entry) => (
                  <li
                    key={entry.id}
                    data-selected={sentence?.id === entry.id}
                    data-playing={entry.source_ranges.some(
                      ([start, end]) => timeMs >= start && timeMs < end,
                    )}
                  >
                    <button
                      type="button"
                      aria-pressed={sentence?.id === entry.id}
                      disabled={!run.source_verified}
                      onClick={() => {
                        setSentence(entry);
                        onSelect(entry);
                      }}
                    >
                      <span className="audio-transcript-time">
                        {formatAudioTime(entry.start_ms, 1)} –{" "}
                        {formatAudioTime(entry.end_ms, 1)}
                        {!!entry.revision && "・修正済み"}
                      </span>
                      <span>{entry.text}</span>
                    </button>
                    {sentence?.id === entry.id && (
                      <SentenceRevisions
                        // 保存後に一覧を読み直しても、開いている修正履歴を閉じない。
                        key={entry.id}
                        path={revisionsPath(path, run.id, entry.id)}
                        text={entry.text}
                        revision={entry.revision ?? 0}
                        onSaved={() => {
                          void client.invalidateQueries({
                            queryKey: [path, actor, run.id],
                          });
                        }}
                      />
                    )}
                  </li>
                ))}
              </ul>
              {material && (
                <Button type="button" variant="ghost" onClick={() => select(material)}>
                  素材区間全体を選択
                </Button>
              )}
            </>
          )}
          {exportError && <p role="alert">{exportError}</p>}
        </div>
      </div>
    </section>
  );
}
