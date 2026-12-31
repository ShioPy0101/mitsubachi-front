import type { AudioWaveform } from "../aiMaterials/waveformPeaks";
import { playbackGain } from "./playbackVolume";

// 切り出す区間の前後に足す長さ（秒）。
export type DownloadPadding = { before: number; after: number };

export const downloadPaddingValid = ({ before, after }: DownloadPadding) =>
  [before, after].every(
    (seconds) => Number.isFinite(seconds) && seconds >= 0 && seconds <= 30,
  );

// source は元のチャンネル構成のまま。use は、モノラル・ステレオにするときに使う側。
export type ChannelOutput = "source" | "mono" | "stereo";
export type ChannelUse = "both" | "left" | "right";
export type DownloadProcessing = {
  autoVolume: boolean;
  output: ChannelOutput;
  use: ChannelUse;
};

// 書き出すチャンネルの、音声全体での最大振幅。読み込み途中の波形では分からないので undefined。
// 統合した波形は左右の平均なので、片側だけの収録では実際より小さい。書き出す音声が割れないよう、使うチャンネルから求める。
function exportPeak(
  waveform: AudioWaveform | undefined,
  { output, use }: DownloadProcessing,
) {
  if (!waveform || waveform.partial) return undefined;
  const { channels = [waveform.peaks] } = waveform;
  const used =
    output === "source" || use === "both"
      ? output === "mono"
        ? [waveform.peaks]
        : channels
      : [channels[use === "left" ? 0 : Math.min(1, channels.length - 1)]];
  let peak = 0;
  for (const peaks of used) for (const value of peaks) if (value > peak) peak = value;
  return peak;
}

// 書き出しの API に渡す、音量とチャンネルの指定。既定のままの項目は送らない。
export function exportProcessing(
  waveform: AudioWaveform | undefined,
  processing: DownloadProcessing,
) {
  const peak = processing.autoVolume ? exportPeak(waveform, processing) : undefined;
  const gain = peak === undefined ? 1 : playbackGain(peak);
  return {
    ...(gain !== 1 && { gain_db: Math.round(2000 * Math.log10(gain)) / 100 }),
    ...(processing.output !== "source" && {
      channel_output: processing.output,
      channel_use: processing.use,
    }),
  };
}
