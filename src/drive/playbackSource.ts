import { useState } from "react";

// ブラウザは MP3 のシーク先を推定で決めるため、長い録音（特に VBR）では表示と音声が数秒ずれる。
// MP3 だけ、サーバーが音声を変えずに MP4 へ格納し直した再生専用ファイルを読む。
const mp3Types = ["audio/mpeg", "audio/mp3"];

function playsMp3InMp4() {
  return document.createElement("audio").canPlayType('audio/mp4; codecs="mp3"') !== "";
}

// 再生専用ファイルを使えないとき（変換の失敗、未対応のブラウザや API）は、元の音声の再生に戻す。
export function usePlaybackSource(
  contentType: string | null | undefined,
  playbackUrl: string,
  originalUrl: string,
) {
  const [supported] = useState(playsMp3InMp4);
  const [failedUrl, setFailedUrl] = useState<string>();
  const usesPlayback =
    supported &&
    mp3Types.includes(contentType?.toLowerCase() ?? "") &&
    failedUrl !== playbackUrl;

  return {
    src: usesPlayback ? playbackUrl : originalUrl,
    // プレイヤーのメニューから保存すると、元の MP3 ではなく再生専用ファイルになってしまう。
    controlsList: usesPlayback ? "nodownload" : undefined,
    onError: (audio: HTMLAudioElement) => {
      // 再生を始めた後の通信エラーで切り替えると、再生位置を失い、ずれる音声に戻る。読み込めなかったときだけ切り替える。
      if (usesPlayback && audio.readyState === HTMLMediaElement.HAVE_NOTHING)
        setFailedUrl(playbackUrl);
    },
  };
}
