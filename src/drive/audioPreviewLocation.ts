export function audioPreviewLocation(
  organizationId: number | null,
  itemId: number,
  startMs?: number,
  // 今の画面。ドライブを開いているなら、フォルダーと検索条件を残してプレビューだけを切り替える。
  current?: { pathname: string; search: string },
) {
  const path =
    organizationId === null ? "/drive" : `/organizations/${organizationId}/drive`;
  const inDrive =
    current &&
    (current.pathname === path || current.pathname.startsWith(`${path}/folder/`));
  const query = new URLSearchParams(inDrive ? current.search : undefined);
  query.set("audioPreview", String(itemId));
  if (startMs !== undefined) query.set("audioAt", String(startMs));
  else query.delete("audioAt");
  return `${inDrive ? current.pathname : path}?${query}`;
}
