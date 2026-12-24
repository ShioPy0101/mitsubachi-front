import { apiRequest } from "../api/client";

// 文章区間の本文を人が直した履歴（Ruby の AiMaterials::TranscriptRevisions）。リビジョン 0 は AI の本文。
export type TranscriptRevision = {
  number: number;
  parent: number;
  text: string;
  restored_from: number | null;
  user: { id: number; name: string } | null;
  created_at: string;
};

export type TranscriptRevisionState = {
  sentence_id: number;
  head: number;
  original: { text: string; start_ms: number; end_ms: number };
  // モデルの途中の出力。システム管理者への応答にだけあり、残っていなければ無い。
  // リビジョンではないので、差分の基・編集・復元には使わない。
  // text_model_text: 文章生成モデルの補正結果（駅名の意思決定より前）。raw_text: 文字起こしモデルの生出力。
  text_model_text?: string;
  raw_text?: string;
  revisions: TranscriptRevision[];
};

export function revisionsPath(
  transcriptPath: string,
  runId: number,
  sentenceId: number,
) {
  return `${transcriptPath}/${runId}/sentences/${sentenceId}/revisions`;
}

export function fetchRevisions(path: string, signal?: AbortSignal) {
  return apiRequest<{ data: TranscriptRevisionState }>(path, { signal }).then(
    ({ data }) => data,
  );
}

export function saveRevision(
  path: string,
  base: number,
  change: { text: string } | { restore: number },
) {
  return apiRequest<{ data: TranscriptRevisionState }>(path, {
    method: "POST",
    body:
      "text" in change
        ? { text: change.text, base_revision: base }
        : { restore_revision: change.restore, base_revision: base },
  }).then(({ data }) => data);
}

export function revisionText(state: TranscriptRevisionState, number: number) {
  return number === 0
    ? state.original.text
    : (state.revisions.find((revision) => revision.number === number)?.text ?? "");
}

export type DiffPart = { kind: "same" | "added" | "removed"; text: string };

// 文字単位の差分（最長共通部分列）。文章区間は数百文字までなので、表は小さい。
// 長すぎる場合は全体の置き換えとして返す。
export function textDiff(before: string, after: string): DiffPart[] {
  const a = Array.from(before);
  const b = Array.from(after);
  if (a.length * b.length > 4_000_000) {
    return [
      ...(before ? [{ kind: "removed" as const, text: before }] : []),
      ...(after ? [{ kind: "added" as const, text: after }] : []),
    ];
  }
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1])
      push("removed", a[i++]);
    else push("added", b[j++]);
  }
  while (i < a.length) push("removed", a[i++]);
  while (j < b.length) push("added", b[j++]);
  return parts;
}
