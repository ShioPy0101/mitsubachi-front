// 音声プレビューの波形の表示範囲（拡大・縮小・スクロール・再生位置への追従）。時刻はミリ秒。全体表示は undefined。
export type View = { start: number; end: number };

// 拡大の上限（表示範囲の最短）。
export const minimumViewMs = 5_000;
// 再生中、再生位置を表示範囲の左からこの割合の位置に置く（左が再生済み、右がこれから再生する部分）。
export const followLead = 0.3;

// 表示範囲を倍率 factor で拡大・縮小する。anchor の時刻は画面上の同じ位置に残す。全体以上になれば全体表示（undefined）。
export function zoomView(
  view: View | undefined,
  fullMs: number,
  factor: number,
  anchor?: number,
) {
  const start = view?.start ?? 0;
  const end = view?.end ?? fullMs;
  const span = Math.max(Math.min(minimumViewMs, fullMs), (end - start) * factor);
  if (span >= fullMs) return undefined;
  const at = anchor ?? (start + end) / 2;
  return moveView(
    { start, end: start + span },
    fullMs,
    at - ((at - start) * span) / (end - start),
  );
}

// 表示範囲の幅を保ったまま、左端を start に動かす（先頭・末尾で止める）。全体表示では動かさない。
export function moveView(view: View | undefined, fullMs: number, start: number) {
  if (!view) return undefined;
  const span = view.end - view.start;
  const next = Math.max(0, Math.min(fullMs - span, start));
  return next === view.start ? view : { start: next, end: next + span };
}

// 停止中のシーク：再生位置が表示範囲の外なら、左から 30% の位置に来るように動かす。範囲内なら動かさない。
export function revealView(view: View | undefined, fullMs: number, ms: number) {
  if (!view || (ms >= view.start && ms <= view.end)) return view;
  return moveView(view, fullMs, ms - (view.end - view.start) * followLead);
}

// 再生中の追従（1 フレームごと）。再生位置が左から 30% に届くまでは動かさず、届いたらその位置に保って連続的にスクロールする。
// 30% より右にある（シークした）ときは、ずれを少しずつ詰めて飛ばない。表示範囲の外に出たときだけ、すぐ 30% に置く。
export function followView(
  view: View | undefined,
  fullMs: number,
  ms: number,
  previousMs: number,
  elapsedMs: number,
) {
  if (!view) return view;
  const span = view.end - view.start;
  const anchor = view.start + span * followLead;
  if (ms >= view.start && ms <= anchor) return view;
  const target = ms - span * followLead;
  if (ms < view.start || ms > view.end) return moveView(view, fullMs, target);
  const advanced = view.start + Math.max(0, ms - previousMs);
  const ease = 1 - Math.exp(-elapsedMs / 400);
  // 戻らず（view.start 以上）、再生位置を 30% より左へ追い越さない（target 以下）。
  const next = Math.max(
    view.start,
    Math.min(target, advanced + (target - advanced) * ease),
  );
  return moveView(view, fullMs, next);
}
