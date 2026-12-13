export function audioPreviewLocation(
  organizationId: number | null,
  itemId: number,
  startMs?: number,
) {
  const path =
    organizationId === null ? "/drive" : `/organizations/${organizationId}/drive`;
  const query = new URLSearchParams({ audioPreview: String(itemId) });
  if (startMs !== undefined) query.set("audioAt", String(startMs));
  return `${path}?${query}`;
}
