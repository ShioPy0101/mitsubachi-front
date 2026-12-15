import { z } from "zod";

// 閉じた失敗ジョブは履歴から再取得しても表示しない。端末ごとの表示設定なので保存先はブラウザ。
const limit = 500;
const stored = z.array(z.number().int());

function dismissedAudioFailuresKey(org: number | null, actor?: number) {
  return `drive-audio-dismissed-failures:${org}:${actor}`;
}

export function readDismissedAudioFailures(org: number | null, actor?: number) {
  try {
    return new Set(
      stored.parse(
        JSON.parse(localStorage.getItem(dismissedAudioFailuresKey(org, actor)) ?? "[]"),
      ),
    );
  } catch {
    return new Set<number>();
  }
}

export function writeDismissedAudioFailures(
  org: number | null,
  actor: number | undefined,
  ids: Set<number>,
) {
  try {
    localStorage.setItem(
      dismissedAudioFailuresKey(org, actor),
      JSON.stringify([...ids].slice(-limit)),
    );
  } catch {
    /* 保存できないブラウザでも、当セッション中は閉じた状態を保つ。 */
  }
}
