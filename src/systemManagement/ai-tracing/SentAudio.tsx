import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../../components/Button";
import { adminDriveItemStreamUrl } from "../api";
import type { AiRequestDetail, AudioBatch } from "./api";
import { duration, number, position } from "./format";

const SHOWN = 50;

// 送信した音声の構成。送った音声そのものは残っていないので、元音声の同じ範囲を再生する。
export function SentAudio({ audio }: { audio: NonNullable<AiRequestDetail["audio"]> }) {
  const player = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState<{ batch: AudioBatch; ms: number }>();
  const [sent, setSent] = useState("");
  const [notice, setNotice] = useState("");
  const play = (batch: AudioBatch, ms: number) => {
    setNotice("");
    const same = playing?.batch.source_id === batch.source_id;
    setPlaying({ batch, ms });
    // 同じ元音声なら読み込み済みなので、その場で移る。違うときは onLoadedMetadata で移る。
    if (same && player.current) {
      player.current.currentTime = ms / 1000;
      void player.current.play();
    }
  };
  const locate = () => {
    const ms = Number(sent) * 1000;
    for (const batch of audio.batches) {
      const part = batch.parts.find(
        (item) => ms >= item.sent_start_ms && ms < item.sent_end_ms,
      );
      if (!part) continue;
      if (batch.source_id == null || batch.source_deleted) {
        setNotice("この位置の元音声は削除されているため、再生できません。");
        return;
      }
      // 再生速度を上げて送ることがあるので、長さの比で元音声の位置に直す。
      const ratio =
        (part.source_end_ms - part.source_start_ms) /
        (part.sent_end_ms - part.sent_start_ms);
      play(batch, part.source_start_ms + (ms - part.sent_start_ms) * ratio);
      return;
    }
    setNotice("その位置は、録音の間に入れた無音か、送信した音声の外です。");
  };
  return (
    <section className="board-section" aria-labelledby="sent-audio">
      <div className="board-section-header">
        <h3 id="sent-audio">送信した音声</h3>
        <span className="board-muted">全体 {duration(audio.request_ms)}</span>
      </div>
      <p className="ai-trace-missing">
        送信した音声ファイルは保存していません。ここで再生できるのは、送った範囲に対応する元音声です（圧縮・速度の変更は反映されません）。
      </p>
      <form
        className="ai-trace-viewer-tools"
        onSubmit={(event) => {
          event.preventDefault();
          locate();
        }}
      >
        <label className="field">
          <span>送信した音声の中の位置（秒）</span>
          <input
            type="number"
            min={0}
            step="any"
            value={sent}
            onChange={(event) => setSent(event.target.value)}
          />
        </label>
        <Button type="submit" variant="secondary" disabled={!sent}>
          対応する元音声を再生
        </Button>
        <span className="board-muted" role="status">
          {notice}
        </span>
      </form>
      {playing && (
        <div className="ai-trace-player">
          <span>
            {playing.batch.source_name}（{position(playing.ms)} から）
          </span>
          <audio
            key={playing.batch.source_id}
            ref={player}
            controls
            src={adminDriveItemStreamUrl(playing.batch.source_id!)}
            onLoadedMetadata={(event) => {
              event.currentTarget.currentTime = playing.ms / 1000;
              void event.currentTarget.play()?.catch(() => undefined);
            }}
            onError={() => setNotice("元音声を再生できませんでした。")}
          />
        </div>
      )}
      {audio.batches.map((batch) => (
        <Batch key={batch.batch_id} batch={batch} onPlay={play} />
      ))}
      {audio.unplaced_count > 0 && (
        <p className="board-muted">
          どの録音の語か決められず、割り当てなかった語が{number(audio.unplaced_count)}
          個あります（処理履歴の「文字起こしの比較」で確認できます）。
        </p>
      )}
    </section>
  );
}

function Batch({
  batch,
  onPlay,
}: {
  batch: AudioBatch;
  onPlay: (batch: AudioBatch, ms: number) => void;
}) {
  const [all, setAll] = useState(false);
  const parts = all ? batch.parts : batch.parts.slice(0, SHOWN);
  const playable = batch.source_id != null && !batch.source_deleted;
  return (
    <details className="ai-trace-batch" open={batch.parts.length <= 10}>
      <summary>
        {batch.source_name ?? "削除されたジョブの録音"}（バッチ {batch.batch_id}・
        {batch.parts.length}区間）
      </summary>
      {batch.audio_job_id && (
        <p>
          <Link to={`/system-admin/ai-jobs/${batch.audio_job_id}`}>
            音声ジョブ #{batch.audio_job_id}
          </Link>
          {" ・ "}
          <Link to={`/system-admin/drive-items/${batch.source_id}`}>元素材を開く</Link>
        </p>
      )}
      <div className="admin-table-scroll">
        <table className="admin-table ai-trace-table">
          <thead>
            <tr>
              <th scope="col">送信音声内の位置</th>
              <th scope="col">元音声の位置</th>
              <th scope="col">再生</th>
            </tr>
          </thead>
          <tbody>
            {parts.map((part) => (
              <tr key={part.sent_start_ms}>
                <td className="ai-trace-tabular" data-label="送信音声内の位置">
                  {position(part.sent_start_ms)} – {position(part.sent_end_ms)}
                </td>
                <td className="ai-trace-tabular" data-label="元音声の位置">
                  {position(part.source_start_ms)} – {position(part.source_end_ms)}
                </td>
                <td>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={!playable}
                    aria-label={`元音声の${position(part.source_start_ms)}から再生`}
                    onClick={() => onPlay(batch, part.source_start_ms)}
                  >
                    再生
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {batch.parts.length > parts.length && (
        <Button type="button" variant="ghost" onClick={() => setAll(true)}>
          残り{batch.parts.length - parts.length}区間を表示
        </Button>
      )}
    </details>
  );
}
