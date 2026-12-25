import { useQuery } from "@tanstack/react-query";
import { formatAudioTime } from "./audioWaveform";
import { fetchDriveAudioDetails } from "./driveAudioAnalysisApi";

export function AudioAnalysisDetails({
  organizationId,
  itemId,
}: {
  organizationId: number;
  itemId: number;
}) {
  const query = useQuery({
    queryKey: ["drive-item-audio-analysis", organizationId, itemId],
    queryFn: () => fetchDriveAudioDetails(organizationId, itemId),
    retry: false,
    refetchInterval: (current) => {
      const state = current.state.data;
      return state &&
        [state.summary_state, state.transcription_state].some(
          (stage) => stage === "queued" || stage === "running",
        )
        ? 2000
        : false;
    },
  });
  const result = query.data;
  if (!result) return null;

  const corrected =
    result.collection_transcription?.trim() || result.corrected_transcription?.trim();
  const original =
    result.transcription_state === "succeeded" && !result.transcription_invalid
      ? result.transcription?.trim()
      : undefined;
  const sentences = result.sentences ?? [];
  const edited = sentences.some(({ revision }) => revision > 0);

  return (
    <section aria-label="AI解析情報">
      <h3>AI解析情報</h3>
      <dl>
        <dt>解析状態</dt>
        <dd>
          {result.error_code
            ? "失敗"
            : [result.summary_state, result.transcription_state].some(
                  (state) => state === "queued" || state === "running",
                )
              ? "処理中"
              : "完了"}
        </dd>
        {(result.transcribed_at || result.summarized_at) && (
          <>
            <dt>解析日時</dt>
            <dd>
              {new Date(
                (result.summarized_at ?? result.transcribed_at)!,
              ).toLocaleString("ja-JP")}
            </dd>
          </>
        )}
        {result.summary?.filename_title && (
          <>
            <dt>AI生成タイトル</dt>
            <dd>{result.summary.filename_title}</dd>
          </>
        )}
        {result.summary?.summary && (
          <>
            <dt>サマリー</dt>
            <dd>{result.summary.summary}</dd>
          </>
        )}
      </dl>
      <h4>{!corrected && original && !edited ? "文字起こし（原文）" : "文字起こし"}</h4>
      {sentences.length > 0 ? (
        // 補正結果の本文は人の編集を含まない。元音声のプレビューや検索と同じ文章区間を表示する。
        <ul className="audio-transcript-sentences" aria-label="文字起こし">
          {sentences.map((sentence, index) => (
            <li key={index} className="audio-analysis-sentence">
              <span className="audio-transcript-time">
                {formatAudioTime(sentence.start_ms, 1)} –{" "}
                {formatAudioTime(sentence.end_ms, 1)}
                {sentence.revision > 0 && "・編集済み"}
              </span>
              <span>{sentence.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>{corrected || original || "表示できる文字起こしはありません。"}</p>
      )}
    </section>
  );
}
