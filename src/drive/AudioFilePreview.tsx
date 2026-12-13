import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { AudioWaveformTrack } from "../aiMaterials/AudioWaveformTrack";
import { formatAudioTime, loadAudioWaveform } from "../aiMaterials/audioWaveform";
import type { DriveItem } from "../api/schemas";
import { streamUrl } from "./api";

export function AudioFilePreview({
  organizationId,
  actor,
  item,
}: {
  organizationId: number | null;
  actor?: number;
  item: DriveItem;
}) {
  const player = useRef<HTMLAudioElement>(null);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const waveform = useQuery({
    queryKey: [
      "drive-audio-waveform",
      organizationId,
      actor,
      item.id,
      item.file_size,
      item.updated_at,
    ],
    queryFn: ({ signal }) =>
      loadAudioWaveform(organizationId, item.id, signal, {
        durationMs: duration * 1000,
        size: item.file_size,
      }),
    enabled: duration > 0,
    staleTime: 300_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    const audio = player.current;
    return () => {
      audio?.pause();
      audio?.removeAttribute("src");
      audio?.load();
    };
  }, []);

  const updateDuration = (audio: HTMLAudioElement) => {
    setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
  };
  const seek = (seconds: number) => {
    if (!player.current) return;
    player.current.currentTime = seconds;
    setTime(seconds);
  };

  return (
    <div className="audio-file-preview">
      {duration > 0 && (
        <div className="audio-file-preview-waveform">
          <AudioWaveformTrack
            waveform={waveform.data}
            durationMs={duration * 1000}
            cursorMs={time * 1000}
            intervals={time > 0 ? [{ start: 0, end: time * 1000, state: "done" }] : []}
          />
          <input
            type="range"
            min={0}
            max={duration}
            step="any"
            value={Math.min(time, duration)}
            onChange={(event) => seek(event.currentTarget.valueAsNumber)}
            aria-label="波形から再生位置を選択"
            aria-valuetext={`${formatAudioTime(time * 1000, 0)} / ${formatAudioTime(duration * 1000, 0)}`}
          />
        </div>
      )}
      {!waveform.data && (
        <p role="status">
          {waveform.isError
            ? "波形を表示できません。音声は再生できます。"
            : "波形を読み込み中"}
        </p>
      )}
      <audio
        ref={player}
        className="preview-media"
        src={streamUrl(organizationId, item.id)}
        controls
        preload="metadata"
        aria-label="音声プレイヤー"
        onLoadedMetadata={(event) => updateDuration(event.currentTarget)}
        onDurationChange={(event) => updateDuration(event.currentTarget)}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onSeeked={(event) => setTime(event.currentTarget.currentTime)}
      />
    </div>
  );
}
