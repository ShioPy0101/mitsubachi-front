import { useQuery } from "@tanstack/react-query";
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
        {result.transcription_model && (
          <>
            <dt>音声認識モデル</dt>
            <dd>{result.transcription_model}</dd>
          </>
        )}
        {result.summary_model && (
          <>
            <dt>補正・命名モデル</dt>
            <dd>{result.summary_model}</dd>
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
      <h4>文字起こし（Gemini補正後）</h4>
      <p>{result.corrected_transcription ?? "補正済みの本文はありません。"}</p>
      {result.transcription && (
        <details>
          <summary>音声認識の原文</summary>
          <p>{result.transcription}</p>
        </details>
      )}
    </section>
  );
}
