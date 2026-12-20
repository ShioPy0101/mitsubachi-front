import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { apiRequest } from "../api/client";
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
  return (
    <section className="audio-file-preview-splits" aria-label="文字起こし区間">
      <div className="audio-file-preview-split-actions">
        <strong>文字起こし区間</strong>
        {runs.data && runs.data.data.length > 1 && (
          <label>
            認識履歴
            <select
              value={run.id}
              onChange={(event) => {
                setRunId(Number(event.currentTarget.value));
                setPage(1);
                setSelected(undefined);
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
          </li>
        ))}
      </ul>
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
    </section>
  );
}
