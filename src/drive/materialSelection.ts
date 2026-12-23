import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { apiRequest } from "../api/client";

// ダウンロードの対象を選ぶ素材区間（録音のすべて。一覧のページには分けない）。
export type MaterialRange = {
  id: number;
  start_ms: number;
  end_ms: number;
  downloadable: boolean;
};

// 既定ではすべての素材区間を選ぶ。外した区間だけを持つので、ページ送りや波形の拡大・縮小・
// スクロールでは選択は変わらない。波形の上と一覧のチェックボックスは同じ状態を指す。
export type MaterialSelection = {
  ranges: MaterialRange[] | undefined;
  isSelected: (id: number) => boolean;
  setSelected: (ids: number[], selected: boolean) => void;
  selectedIds: number[];
};

export function transcriptPath(organizationId: number | null, itemId: number) {
  return organizationId === null
    ? `/api/v1/drive_items/${itemId}/audio_transcripts`
    : `/api/v1/organizations/${organizationId}/drive_items/${itemId}/audio_transcripts`;
}

export function useMaterialSelection(
  path: string,
  actor: number | undefined,
  run: { id: number; source_verified: boolean } | undefined,
): MaterialSelection {
  const ranges = useQuery({
    queryKey: [path, actor, run?.id, "material_ranges"],
    queryFn: ({ signal }) =>
      apiRequest<{ data: { materials: MaterialRange[] } }>(
        `${path}/${run?.id}/spans?view=material_ranges`,
        { signal },
      ),
    enabled: !!run?.source_verified,
    retry: false,
  });
  // 認識履歴を切り替えたら、その履歴のすべての素材区間を選び直す。
  const [excluded, setExcluded] = useState<{ run?: number; ids: Set<number> }>({
    ids: new Set(),
  });
  const current = excluded.run === run?.id ? excluded.ids : undefined;
  const setSelected = useCallback(
    (ids: number[], selected: boolean) =>
      setExcluded((previous) => {
        const next = new Set(previous.run === run?.id ? previous.ids : []);
        for (const id of ids) {
          if (selected) next.delete(id);
          else next.add(id);
        }
        return { run: run?.id, ids: next };
      }),
    [run?.id],
  );
  const data = run?.source_verified ? ranges.data?.data.materials : undefined;
  const selectedIds = useMemo(
    () =>
      (data ?? [])
        .filter(({ id, downloadable }) => downloadable && !current?.has(id))
        .map(({ id }) => id),
    [data, current],
  );
  return {
    ranges: data,
    isSelected: (id) => !current?.has(id),
    setSelected,
    selectedIds,
  };
}

// 余白を付けた区間を時系列にまとめ、重なる部分を一度だけ数えた長さ（ミリ秒）。サーバーも同じように結合する。
export function paddedDuration(
  ranges: { start_ms: number; end_ms: number }[],
  beforeMs: number,
  afterMs: number,
  durationMs: number,
) {
  const padded = ranges
    .map(
      ({ start_ms, end_ms }) =>
        [Math.max(0, start_ms - beforeMs), Math.min(durationMs, end_ms + afterMs)] as [
          number,
          number,
        ],
    )
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let last: [number, number] | undefined;
  for (const [start, end] of padded) {
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else {
      if (last) total += last[1] - last[0];
      last = [start, end];
    }
  }
  return last ? total + last[1] - last[0] : 0;
}
