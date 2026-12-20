import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiRequest, apiUrl } from "../api/client";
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

type TranscriptRun = {
  id: number;
  created_at: string;
  duration_ms: number | null;
  source_verified: boolean;
  needs_retranscription: boolean;
};

export function AudioTranscriptPanel({
  organizationId,
  itemId,
  actor,
  timeMs,
  onSelect,
}: {
  organizationId: number | null;
  itemId: number;
  actor?: number;
  timeMs: number;
  onSelect: (span: TranscriptSpan | undefined) => void;
}) {
  const path =
    organizationId === null
      ? `/api/v1/drive_items/${itemId}/audio_transcripts`
      : `/api/v1/organizations/${organizationId}/drive_items/${itemId}/audio_transcripts`;
  const [runId, setRunId] = useState<number>();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number>();
  const [modal, setModal] = useState(false);
  const [selectedSpans, setSelectedSpans] = useState<TranscriptSpan[]>([]);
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
  const run =
    runs.data?.data?.find((entry) => entry.id === runId) ?? runs.data?.data?.[0];
  const rows = useQuery({
    queryKey: [path, actor, run?.id, page],
    queryFn: ({ signal }) =>
      apiRequest<{ data: { spans: TranscriptSpan[]; next_page: number | null } }>(
        `${path}/${run?.id}/spans?page=${page}`,
        { signal },
      ),
    enabled: !!run,
    retry: false,
  });
  if (!run) return null;
  const download = async (
    spans: TranscriptSpan[],
    beforeMs: number,
    afterMs: number,
  ) => {
    setExporting(true);
    setExportError("");
    try {
      const reply = await apiRequest<{ data: { token: string; duration_ms: number } }>(
        `${path}/${run.id}/exports`,
        {
          method: "POST",
          body: {
            span_ids: spans.map((span) => span.id),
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
  const paddingValid =
    Number.isFinite(before) &&
    Number.isFinite(after) &&
    before >= 0 &&
    before <= 30 &&
    after >= 0 &&
    after <= 30;
  const duration = run.duration_ms ?? 0;
  const combined = selectedSpans
    .flatMap((span) => span.source_ranges)
    .map(
      ([start, end]) =>
        [
          Math.max(0, start - Math.round(before * 1000)),
          Math.min(duration, end + Math.round(after * 1000)),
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
        <button type="button" onClick={() => setPage(page - 1)}>
          前の100区間
        </button>
      )}
      {rows.data?.data.next_page && (
        <button type="button" onClick={() => setPage(page + 1)}>
          次の100区間
        </button>
      )}
    </div>
  );
  return (
    <section className="audio-file-preview-splits" aria-label="文字起こし区間">
      <div className="audio-file-preview-split-actions">
        <strong>文字起こし区間</strong>
        {run.source_verified && (
          <button
            type="button"
            onClick={() => {
              setSelectedSpans([]);
              setExportError("");
              setModal(true);
            }}
          >
            複数区間をダウンロード
          </button>
        )}
        {runs.data && runs.data.data.length > 1 && (
          <label>
            認識履歴
            <select
              value={run.id}
              onChange={(event) => {
                setRunId(Number(event.currentTarget.value));
                setPage(1);
                setSelected(undefined);
                setSelectedSpans([]);
                onSelect(undefined);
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
      </div>
      {run.needs_retranscription && (
        <p role="status">
          一部の時刻情報または元音声の確認情報がありません。すべての区間を利用するには再認識してください。
        </p>
      )}
      {rows.isPending && <p role="status">文字起こしを読み込み中</p>}
      {rows.isError && <p role="alert">文字起こしを取得できませんでした。</p>}
      <ul className="audio-transcript-list">
        {rows.data?.data.spans.map((span) => (
          <li
            key={span.id}
            data-playing={span.source_ranges.some(
              ([start, end]) => timeMs >= start && timeMs < end,
            )}
          >
            <button
              type="button"
              aria-pressed={selected === span.id}
              disabled={!run.source_verified}
              onClick={() => {
                setSelected(span.id);
                onSelect(span);
              }}
            >
              <span>
                {formatAudioTime(span.start_ms, 0)} – {formatAudioTime(span.end_ms, 0)}
              </span>
              <span>{span.text}</span>
            </button>
            <button
              type="button"
              disabled={!span.downloadable || exporting}
              onClick={() => void download([span], 1000, 1000)}
            >
              ダウンロード
            </button>
          </li>
        ))}
      </ul>
      {pageControls}
      {exportError && !modal && <p role="alert">{exportError}</p>}
      <Modal
        open={modal}
        title="区間を結合してダウンロード"
        onClose={() => setModal(false)}
      >
        <ul className="audio-transcript-list">
          {rows.data?.data.spans.map((span) => (
            <li key={span.id}>
              <label>
                <input
                  type="checkbox"
                  disabled={
                    !span.downloadable ||
                    (selectedSpans.length >= 1000 &&
                      !selectedSpans.some((entry) => entry.id === span.id))
                  }
                  checked={selectedSpans.some((entry) => entry.id === span.id)}
                  onChange={(event) => {
                    const checked = event.currentTarget.checked;
                    setSelectedSpans((current) =>
                      checked
                        ? [...current, span]
                        : current.filter((entry) => entry.id !== span.id),
                    );
                  }}
                />
                {formatAudioTime(span.start_ms, 0)} – {formatAudioTime(span.end_ms, 0)}{" "}
                {span.text}
              </label>
            </li>
          ))}
        </ul>
        {pageControls}
        <div className="audio-file-preview-split-actions">
          <label>
            前の余白（秒）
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
            後の余白（秒）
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
          {selectedSpans.length}区間・合計{" "}
          {paddingValid ? formatAudioTime(total, 1) : "—"}
        </p>
        {exportError && <p role="alert">{exportError}</p>}
        <div className="modal-actions">
          <button type="button" onClick={() => setSelectedSpans([])}>
            選択解除
          </button>
          <button
            type="button"
            disabled={!selectedSpans.length || !paddingValid || exporting}
            onClick={() =>
              void download(
                selectedSpans,
                Math.round(before * 1000),
                Math.round(after * 1000),
              )
            }
          >
            結合ダウンロード
          </button>
        </div>
      </Modal>
    </section>
  );
}
