import type { AiRequestDetail } from "./api";
import { number, position } from "./format";
import {
  missingTranscriptReasons,
  recoveryStatuses,
  repetitionReasons,
} from "./labels";

type Recovery = NonNullable<AiRequestDetail["recovery"]>;

const named = (labels: Record<string, string>, codes: string[]) =>
  codes.map((code) => labels[code] ?? code).join("、");

// 途中で終わった応答や異常反復を含む応答から、何を除き、録音ごとに何を採用したか。
// 反復した文そのものは本文なので、閲覧を記録する「送信内容と応答」で開く。
export function AnswerRecovery({
  recovery,
  audio,
}: {
  recovery: Recovery;
  audio: AiRequestDetail["audio"];
}) {
  const sources = new Map(
    audio?.batches.map((batch) => [batch.batch_id, batch.source_name]),
  );
  const source = (id: number) => sources.get(id) ?? `バッチ ${id}`;
  return (
    <section className="board-section" aria-labelledby="answer-recovery">
      <div className="board-section-header">
        <h3 id="answer-recovery">応答の部分採用</h3>
        <span className="board-muted">
          応答の{number(recovery.pieces_before)}語のうち
          {number(recovery.pieces_after)}語を後段へ渡しました
        </span>
      </div>
      <p className="ai-trace-missing">
        {recovery.provider_state === "incomplete" &&
          "提供元は応答を途中で終えています。"}
        欠けている部分は無音ではなく、文字起こしがない音声です。生の応答は変えずに残しています。
      </p>
      {recovery.repetitions.map((item) => (
        <div key={item.first_index} className="ai-trace-callout">
          <strong>
            {number(item.pattern_words)}語の並びが{number(item.repeats)}
            回続いたうち、{number(item.removed_words)}語を除きました
          </strong>
          <ul>
            <li>
              応答の{number(item.first_index + 1)}〜{number(item.last_index + 1)}語目
              {item.provider_start_ms != null &&
                item.provider_end_ms != null &&
                `・提供元の時刻 ${position(item.provider_start_ms)} – ${position(item.provider_end_ms)}`}
            </li>
            <li>
              根拠：{named(repetitionReasons, item.reasons)}（時刻のある
              {number(item.timed_words)}語のうち{number(item.short_words)}
              語が10ms以下）
            </li>
            <li>影響した録音：{item.batch_ids.map(source).join("、") || "なし"}</li>
          </ul>
        </div>
      ))}
      <div className="admin-table-scroll">
        <table className="admin-table ai-trace-table">
          <thead>
            <tr>
              <th scope="col">録音</th>
              <th scope="col">採用</th>
              <th scope="col">採用した語</th>
              <th scope="col">文字起こしがない範囲（元音声）</th>
            </tr>
          </thead>
          <tbody>
            {recovery.batches.map((batch) => (
              <tr key={batch.batch_id}>
                <td data-label="録音">{source(batch.batch_id)}</td>
                <td data-label="採用">
                  {recoveryStatuses[batch.status] ?? batch.status}
                  {batch.reasons.length > 0 &&
                    `（${named(missingTranscriptReasons, batch.reasons)}）`}
                </td>
                <td className="ai-trace-tabular" data-label="採用した語">
                  {number(batch.words)}
                </td>
                <td
                  className="ai-trace-tabular"
                  data-label="文字起こしがない範囲（元音声）"
                >
                  {batch.missing
                    .map(([from, to]) => `${position(from)} – ${position(to)}`)
                    .join("、") || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
