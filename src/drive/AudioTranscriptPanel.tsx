import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { apiRequest, apiUrl } from "../api/client";
import { Button } from "../components/Button";
import { formatAudioTime } from "../aiMaterials/audioWaveform";
import type { AudioWaveform } from "../aiMaterials/waveformPeaks";
import { downloadDriveItem } from "./api";
import {
  AudioDownloadDialog,
  type DownloadMaterials,
  type DownloadRange,
} from "./AudioDownloadDialog";
import {
  paddedDuration,
  transcriptPath,
  type MaterialSelection,
} from "./materialSelection";
import {
  downloadPaddingValid,
  exportProcessing,
  type DownloadPadding,
  type DownloadProcessing,
} from "./audioDownload";
import { joinSentences } from "./joinSentences";
import { SentenceRow } from "./SentenceRevisions";
import { useInvalidateTranscripts } from "./transcriptSearch";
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

// 素材の本文は AI の補正結果のままなので、人が直した文章があれば文章区間の本文を見出しに使う。
const currentText = ({ sentences, text }: Material) =>
  sentences.some(({ revision }) => !!revision)
    ? joinSentences(sentences.map((sentence) => sentence.text))
    : text;

// 素材の一覧の 1 ページの件数（サーバーの TranscriptQuery::PAGE_SIZE と同じ）。
const materialsPageSize = 100;

export function AudioTranscriptPanel({
  organizationId,
  itemId,
  actor,
  timeMs,
  onSelect,
  fallback,
  selection,
  readOnly = false,
  readOnlyNote,
  autoVolume = false,
  waveform,
  downloadOpen = false,
  onDownloadClose,
  onRunChange,
  onPendingChange,
  focusMaterial,
  onMaterialChange,
}: {
  organizationId: number | null;
  itemId: number;
  actor?: number;
  timeMs: number;
  onSelect: (span: TranscriptSpan | undefined) => void;
  fallback?: React.ReactNode;
  // ダウンロードする素材区間の選択（波形の上の選択と同じ状態）。
  selection?: MaterialSelection;
  // 本文の編集を出さない（API も拒否する）。音声区間のダウンロードは閲覧できる利用者に許されているので出す。
  readOnly?: boolean;
  // 閲覧だけができる理由の案内。
  readOnlyNote?: string;
  // 再生画面の「音量を自動調整」。ダウンロードの設定の初期値にする。
  autoVolume?: boolean;
  // 読み終えた波形。ダウンロードする音声の音量と、元の音声のチャンネル数を求める。
  waveform?: AudioWaveform;
  // ダウンロードの設定を開いているか。開くボタンは、プレビューの上部のファイルの操作にある。
  downloadOpen?: boolean;
  onDownloadClose?: () => void;
  onRunChange?: (run: TranscriptRun | undefined) => void;
  // 解析結果の有無がまだ分からないか。
  onPendingChange?: (pending: boolean) => void;
  // 波形の上で押した素材。一覧のページを開き、その素材の詳細を表示する（key は押すたびに変わる）。
  // 呼び出し側は onSelect・onMaterialChange を待たずに、再生位置と詳細の素材を変える。
  focusMaterial?: { id: number; key: number };
  // 詳細を表示している素材が変わったとき（ダウンロードの対象とは別の状態）。
  onMaterialChange?: (id: number | undefined) => void;
}) {
  const path = transcriptPath(organizationId, itemId);
  const client = useQueryClient();
  const invalidateTranscripts = useInvalidateTranscripts(organizationId);
  const [runId, setRunId] = useState<number>();
  const [page, setPage] = useState(1);
  const [material, setMaterial] = useState<Material>();
  const [sentence, setSentence] = useState<TranscriptSpan>();
  // ダウンロードの前後の余白（秒）。設定はダイアログで変え、合計時間は一覧の見出しにも出す。
  const [padding, setPadding] = useState<DownloadPadding>({ before: 1, after: 1 });
  // 1つの文章だけをダウンロードするとき。余白は素材とは別に持ち、開くたびに 0 に戻す。
  const [sentenceDownload, setSentenceDownload] = useState<{
    span: TranscriptSpan;
    padding: DownloadPadding;
  }>();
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
  // 組織を選んでいない画面では問い合わせないので、isPending ではなく isLoading で判定する。
  const pending = runs.isLoading;
  useEffect(() => onPendingChange?.(pending), [pending, onPendingChange]);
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
  const [focusSeen, setFocusSeen] = useState<number>();
  const list = useRef<HTMLUListElement>(null);
  const loaded = rows.data?.data.materials;
  const ranges = selection?.ranges;
  // 波形の上で押した素材の詳細を開く（再生位置と詳細の素材は呼び出し側が先に変えている）。今のページに無ければ、
  // 素材の並び（開始時刻順）からページを求めて開き、読み終えてから選ぶ。
  if (focusMaterial && focusSeen !== focusMaterial.key && loaded) {
    const found = loaded.find(({ id }) => id === focusMaterial.id);
    const index = ranges?.findIndex(({ id }) => id === focusMaterial.id) ?? -1;
    const target = index < 0 ? page : Math.floor(index / materialsPageSize) + 1;
    if (found) {
      setFocusSeen(focusMaterial.key);
      setMaterial(found);
      setSentence(undefined);
    } else if (target !== page) setPage(target);
    else setFocusSeen(focusMaterial.key);
  }
  // 狭い画面では一覧だけがスクロールするので、選んだ素材を見える位置まで動かす。
  // scrollIntoView はモーダルの本文も動かし、押した波形が画面の外へずれるので使わない。
  useEffect(() => {
    const row =
      material && list.current?.querySelector(`[data-material-id="${material.id}"]`);
    if (!list.current || !row) return;
    const view = list.current.getBoundingClientRect();
    const { top, bottom } = row.getBoundingClientRect();
    if (top < view.top) list.current.scrollTop -= view.top - top;
    else if (bottom > view.bottom) list.current.scrollTop += bottom - view.bottom;
  }, [material]);
  if (!run) return runs.isPending ? null : (fallback ?? null);
  const data = rows.data?.data;
  // 本文を直した後に読み直した一覧から、選んでいる素材区間の文章区間を引く。
  const visibleSentences =
    (material && data?.materials.find(({ id }) => id === material.id))?.sentences ??
    material?.sentences ??
    data?.sentences ??
    [];
  // ダウンロードできる素材。元音声の確認情報が無いときは、どれも切り出せない。
  const downloadable = run.source_verified
    ? (ranges?.filter((entry) => entry.downloadable) ?? [])
    : [];
  const chosen = downloadable.filter(({ id }) => selection?.selectedIds.includes(id));
  const select = (next?: Material) => {
    setMaterial(next);
    setSentence(undefined);
    onSelect(next);
    onMaterialChange?.(next?.id);
  };
  // 素材か文章の区間を、サーバーで切り出してつなげ、ブラウザのダウンロードとして受け取る。
  const exportSpans = async (
    spans: { id: number }[],
    selection: "materials" | "sentences" | "source",
    { before, after }: DownloadPadding,
    processing: ReturnType<typeof exportProcessing>,
  ) => {
    const reply = await apiRequest<{ data: { token: string } }>(
      `${path}/${run.id}/exports`,
      {
        method: "POST",
        body: {
          span_ids: spans.map(({ id }) => id),
          selection,
          before_ms: Math.round(before * 1000),
          after_ms: Math.round(after * 1000),
          ...processing,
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
  };
  const materialsAvailable = run.source_verified && !!ranges && ranges.length > 0;
  const paddingValid = downloadPaddingValid(padding);
  const amount = (spans: typeof downloadable): DownloadMaterials => ({
    count: spans.length,
    totalMs: paddingValid
      ? paddedDuration(
          spans,
          Math.round(padding.before * 1000),
          Math.round(padding.after * 1000),
          run.duration_ms ?? 0,
        )
      : undefined,
  });
  const chosenAmount = amount(chosen);
  const closeDownload = () => {
    setExportError("");
    setSentenceDownload(undefined);
    onDownloadClose?.();
  };
  const startDownload = async (
    range: DownloadRange,
    processing: DownloadProcessing,
  ) => {
    setExporting(true);
    setExportError("");
    try {
      const processingOptions = exportProcessing(waveform, processing);
      if (range === "source") {
        // 加工が不要なら元ファイルをそのまま受け取り、再エンコードしない。
        if (!run.source_verified || Object.keys(processingOptions).length === 0)
          await downloadDriveItem(organizationId, itemId);
        else
          await exportSpans([], "source", { before: 0, after: 0 }, processingOptions);
      } else if (range === "sentence") {
        if (sentenceDownload)
          await exportSpans(
            [sentenceDownload.span],
            "sentences",
            sentenceDownload.padding,
            processingOptions,
          );
      } else
        await exportSpans(
          range === "all" ? downloadable : chosen,
          "materials",
          padding,
          processingOptions,
        );
      closeDownload();
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "ダウンロードを準備できませんでした。",
      );
    } finally {
      setExporting(false);
    }
  };
  const pageControls = (data?.next_page || page > 1) && (
    <div className="audio-transcript-pages">
      {page > 1 && (
        <Button type="button" variant="secondary" onClick={() => setPage(page - 1)}>
          前の素材を表示
        </Button>
      )}
      {data?.next_page && (
        <Button type="button" variant="secondary" onClick={() => setPage(page + 1)}>
          続きの素材を表示
        </Button>
      )}
    </div>
  );
  return (
    <section className="audio-transcript-panel" aria-label="解析結果">
      <div className="audio-transcript-header">
        <h3>解析結果</h3>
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
        {materialsAvailable && (
          <span className="audio-transcript-download-summary" aria-live="polite">
            選択中 {chosen.length}/{ranges.length}件・合計{" "}
            {chosenAmount.totalMs === undefined
              ? "—"
              : formatAudioTime(chosenAmount.totalMs, 1)}
          </span>
        )}
      </div>
      {readOnly && readOnlyNote && (
        <p className="form-message form-message-info">{readOnlyNote}</p>
      )}
      {run.needs_retranscription && (
        <p role="status">一部の時刻情報または元音声の確認情報がありません。</p>
      )}
      {rows.isPending && <p role="status">解析結果を読み込み中</p>}
      {rows.isError && <p role="alert">解析結果を取得できませんでした。</p>}
      <div className="audio-transcript-layout">
        <div className="audio-transcript-sidebar">
          <div className="audio-transcript-sidebar-header">
            <Button
              type="button"
              variant="ghost"
              aria-pressed={!material && !sentence}
              title="録音全体のサマリーと文字起こしを表示"
              onClick={() => select()}
            >
              素材一覧
            </Button>
            {materialsAvailable && (
              <div
                className="audio-transcript-bulk"
                role="group"
                aria-label="素材の選択"
              >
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
              </div>
            )}
          </div>
          <ul className="audio-transcript-list" aria-label="素材" ref={list}>
            {data?.materials.map((entry) => (
              <li
                key={entry.id}
                data-material-id={entry.id}
                data-playing={timeMs >= entry.start_ms && timeMs < entry.end_ms}
              >
                {selection?.ranges && (
                  <input
                    type="checkbox"
                    aria-label={`${formatAudioTime(entry.start_ms, 1)}からの素材をダウンロードする`}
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
                  <span>{entry.title || currentText(entry).slice(0, 100)}</span>
                </button>
              </li>
            ))}
          </ul>
          {pageControls}
        </div>
        <div className="audio-transcript-content">
          <section className="audio-transcript-summary" aria-label="サマリー">
            <h4>{material ? "素材のサマリー" : "全体サマリー"}</h4>
            <p>
              {(material ? material.summary : data?.summary) ||
                "サマリーは保存されていません。"}
            </p>
          </section>
          <h4 className="audio-transcript-sticky">文字起こし</h4>
          {visibleSentences.length === 0 ? (
            // 文章の区切りが無い結果（語の時刻を持たない以前の解析）は、本文をそのまま出す。
            <p className="audio-transcript-text">
              {material?.text || data?.transcription || "文字起こしはありません。"}
            </p>
          ) : (
            <ul className="audio-transcript-sentences" aria-label="文字起こし">
              {visibleSentences.map((entry) => (
                <SentenceRow
                  // 保存後に一覧を読み直しても、開いている編集・編集履歴を閉じない。
                  key={entry.id}
                  entry={entry}
                  path={revisionsPath(path, run.id, entry.id)}
                  selected={sentence?.id === entry.id}
                  playing={entry.source_ranges.some(
                    ([start, end]) => timeMs >= start && timeMs < end,
                  )}
                  selectable={run.source_verified}
                  readOnly={readOnly}
                  onDownload={
                    entry.downloadable
                      ? () =>
                          setSentenceDownload({
                            span: entry,
                            padding: { before: 0, after: 0 },
                          })
                      : undefined
                  }
                  onSelect={() => {
                    setSentence(entry);
                    onSelect(entry);
                  }}
                  onSaved={() => {
                    void client.invalidateQueries({ queryKey: [path, actor, run.id] });
                    invalidateTranscripts();
                  }}
                />
              ))}
            </ul>
          )}
          {material && visibleSentences.length > 0 && (
            <Button type="button" variant="ghost" onClick={() => select(material)}>
              素材全体を選択
            </Button>
          )}
        </div>
      </div>
      <AudioDownloadDialog
        open={downloadOpen || !!sentenceDownload}
        sentence={sentenceDownload?.span}
        sourceDurationMs={run.duration_ms ?? undefined}
        sourceVerified={run.source_verified}
        all={amount(downloadable)}
        selected={chosenAmount}
        padding={sentenceDownload?.padding ?? padding}
        onPaddingChange={(next) =>
          sentenceDownload
            ? setSentenceDownload({ ...sentenceDownload, padding: next })
            : setPadding(next)
        }
        autoVolume={autoVolume}
        volumeReady={!!waveform}
        channelCount={waveform && (waveform.channels?.length ?? 1)}
        exporting={exporting}
        error={exportError}
        onClose={closeDownload}
        onDownload={(range, processing) => void startDownload(range, processing)}
      />
    </section>
  );
}
