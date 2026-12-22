import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiRequest, apiUrl } from "../api/client";
import { Button } from "../components/Button";
import { Modal } from "../components/Modal";
import { formatAudioTime } from "../aiMaterials/audioWaveform";

export type TranscriptSpan = {
  id: number;
  start_ms: number;
  end_ms: number;
  source_ranges: [number, number][];
  text: string;
  downloadable: boolean;
};

type Material = TranscriptSpan & {
  title?: string;
  summary?: string;
  sentences: TranscriptSpan[];
};
type TranscriptRun = {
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
}: {
  organizationId: number | null;
  itemId: number;
  actor?: number;
  timeMs: number;
  onSelect: (span: TranscriptSpan | undefined) => void;
  fallback?: React.ReactNode;
}) {
  const path =
    organizationId === null
      ? `/api/v1/drive_items/${itemId}/audio_transcripts`
      : `/api/v1/organizations/${organizationId}/drive_items/${itemId}/audio_transcripts`;
  const [runId, setRunId] = useState<number>();
  const [page, setPage] = useState(1);
  const [material, setMaterial] = useState<Material>();
  const [sentence, setSentence] = useState<TranscriptSpan>();
  const [modal, setModal] = useState(false);
  const [selectedMaterials, setSelectedMaterials] = useState<Material[]>([]);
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
  const visibleSentences = material?.sentences ?? data?.sentences ?? [];
  const select = (next?: Material) => {
    setMaterial(next);
    setSentence(undefined);
    onSelect(next);
  };
  const download = async (
    spans: TranscriptSpan[],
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
      setModal(false);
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
  const combined = selectedMaterials
    .map(
      ({ start_ms, end_ms }) =>
        [
          Math.max(0, start_ms - Math.round(before * 1000)),
          Math.min(run.duration_ms ?? 0, end_ms + Math.round(after * 1000)),
        ] as [number, number],
    )
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of combined) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  const total = merged.reduce((sum, [start, end]) => sum + end - start, 0);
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
                setSelectedMaterials([]);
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
        {run.source_verified && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setSelectedMaterials([]);
              setExportError("");
              setModal(true);
            }}
          >
            複数区間をダウンロード
          </Button>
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
          <h3>
            {active
              ? `${formatAudioTime(active.start_ms, 1)} – ${formatAudioTime(active.end_ms, 1)}`
              : "音声全体"}
          </h3>
          <h4>{material ? "素材区間のサマリー" : "全体サマリー"}</h4>
          <p>
            {(material ? material.summary : data?.summary) ||
              "サマリーは保存されていません。"}
          </p>
          <h4>文字起こし</h4>
          <p className="audio-transcript-text">
            {active?.text || data?.transcription || "文字起こしはありません。"}
          </p>
          {visibleSentences.length > 0 && (
            <>
              <h4>文章区間</h4>
              <ul className="audio-transcript-list audio-transcript-sentences">
                {visibleSentences.map((entry) => (
                  <li
                    key={entry.id}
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
                      </span>
                      <span>{entry.text}</span>
                    </button>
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
          {exportError && !modal && <p role="alert">{exportError}</p>}
        </div>
      </div>
      <Modal
        open={modal}
        title="素材区間を結合してダウンロード"
        onClose={() => setModal(false)}
      >
        <ul className="audio-transcript-list">
          {data?.materials.map((entry) => (
            <li key={entry.id}>
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  disabled={
                    !entry.downloadable ||
                    (selectedMaterials.length >= 1000 &&
                      !selectedMaterials.some(({ id }) => id === entry.id))
                  }
                  checked={selectedMaterials.some(
                    (selected) => selected.id === entry.id,
                  )}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setSelectedMaterials((current) =>
                      checked
                        ? [...current, entry]
                        : current.filter(({ id }) => id !== entry.id),
                    );
                  }}
                />
                {formatAudioTime(entry.start_ms, 1)} –{" "}
                {formatAudioTime(entry.end_ms, 1)}{" "}
                {entry.title || entry.text.slice(0, 100)}
              </label>
            </li>
          ))}
        </ul>
        {pageControls}
        <div className="audio-file-preview-split-actions">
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
        </div>
        <p>
          {selectedMaterials.length}区間・合計{" "}
          {paddingValid ? formatAudioTime(total, 1) : "—"}
        </p>
        {exportError && <p role="alert">{exportError}</p>}
        <div className="modal-actions">
          <Button
            type="button"
            variant="secondary"
            onClick={() => setSelectedMaterials([])}
          >
            選択解除
          </Button>
          <Button
            type="button"
            disabled={!selectedMaterials.length || !paddingValid || exporting}
            onClick={() =>
              void download(
                selectedMaterials,
                "materials",
                Math.round(before * 1000),
                Math.round(after * 1000),
              )
            }
          >
            結合ダウンロード
          </Button>
        </div>
      </Modal>
    </section>
  );
}
