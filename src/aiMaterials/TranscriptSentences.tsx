import { formatAudioTime } from "./audioWaveform";

/** 文章区間の時刻と本文の一覧。読むだけで、再生や編集はしない。 */
export function TranscriptSentences({
  sentences,
}: {
  sentences: { start_ms: number; end_ms: number; text: string; revision?: number }[];
}) {
  return (
    <ul className="audio-transcript-sentences" aria-label="文字起こし">
      {sentences.map((sentence, index) => (
        <li key={index} className="audio-analysis-sentence">
          <span className="audio-transcript-time">
            {formatAudioTime(sentence.start_ms, 1)} –{" "}
            {formatAudioTime(sentence.end_ms, 1)}
            {!!sentence.revision && "・編集済み"}
          </span>
          <span>{sentence.text}</span>
        </li>
      ))}
    </ul>
  );
}
