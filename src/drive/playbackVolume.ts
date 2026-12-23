import { useEffect, useRef, type RefObject } from "react";
import type { AudioWaveform } from "../aiMaterials/waveformPeaks";

// 再生画面の「音量を自動調整」。音声ファイル全体の最大振幅を playbackPeakDb にそろえる倍率（ピークノーマライゼーション）を
// 再生音量（Web Audio の GainNode）とダウンロードに掛ける。波形の表示倍率（waveformDisplayGain）とは別で、音声ファイル・素材は変えない。
// AI素材整理の認識用の音量調整とは別の機能で、値も別に持つ。
export const playbackPeakDb = -1;
// 無音に近い録音で雑音を急に大きくしすぎないための上限（約 32 倍）。
export const playbackMaximumGainDb = 30;

// 全体の最大振幅（0〜1）を playbackPeakDb にする倍率。無音は 1（そのまま）。
export function playbackGain(peak: number) {
  if (!Number.isFinite(peak) || peak <= 0) return 1;
  return Math.min(
    Math.pow(10, playbackPeakDb / 20) / peak,
    Math.pow(10, playbackMaximumGainDb / 20),
  );
}

// 波形から全体の最大振幅を求める。読み込み途中の波形では全体の最大が分からないので undefined。
export function waveformPeak(waveform: AudioWaveform | undefined) {
  if (!waveform || waveform.partial) return undefined;
  let peak = 0;
  for (const value of waveform.peaks) peak = Math.max(peak, value);
  return peak;
}

type Graph = { context: AudioContext; gain: GainNode };

// <audio> の出力を GainNode に通して gain を掛ける。connect() は最初に有効にしたとき（ユーザー操作の中）に呼び、
// それまでは Web Audio につながず通常の再生のまま。一度つないだ要素は戻せないため、無効にしたときは倍率を 1 にする。
// 再生中に切り替えても要素の再生位置は変わらない。
export function usePlaybackGain(
  player: RefObject<HTMLAudioElement | null>,
  gain: number,
) {
  const graph = useRef<Graph | null>(null);

  useEffect(
    () => () => {
      void graph.current?.context.close().catch(() => undefined);
      graph.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!graph.current) return;
    const { context, gain: node } = graph.current;
    if (context.state === "suspended") void context.resume().catch(() => undefined);
    // 切り替えの音のつながりを滑らかにする（約 15 ms）。
    node.gain.cancelScheduledValues(context.currentTime);
    node.gain.setTargetAtTime(gain, context.currentTime, 0.005);
  }, [gain]);

  // Web Audio につなぐ。つなげなかった場合は false。
  return () => {
    const audio = player.current;
    if (graph.current) return true;
    if (!audio) return false;
    try {
      const context = new AudioContext();
      const node = context.createGain();
      context
        .createMediaElementSource(audio)
        .connect(node)
        .connect(context.destination);
      graph.current = { context, gain: node };
      return true;
    } catch {
      return false;
    }
  };
}
