import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { z } from "zod";

import { apiRequest } from "../api/client";
import { adminListSchema } from "../api/schemas";
import { driveKeys } from "../drive/api";

const tagSchema = z.object({
  id: z.number(),
  name: z.string(),
  // ゴミ箱のファイルを除いた、付いているファイルの数。
  file_count: z.number(),
});
const tagsSchema = adminListSchema(tagSchema);

export type Tag = z.infer<typeof tagSchema>;
type TagName = Pick<Tag, "id" | "name">;

export const tagKeys = {
  all: (organizationId: number | null) => ["tags", organizationId] as const,
  list: (organizationId: number | null, input: object) =>
    [...tagKeys.all(organizationId), "list", input] as const,
};

const path = (organizationId: number, suffix = "") =>
  `/api/v1/organizations/${organizationId}/tags${suffix}`;

export async function fetchTags(
  organizationId: number,
  { query, page, perPage }: { query: string; page: number; perPage: number },
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({
    page: String(page),
    per_page: String(perPage),
  });
  if (query) params.set("q", query);
  return tagsSchema.parse(
    await apiRequest<unknown>(path(organizationId, `?${params}`), { signal }),
  );
}

export function renameTag(organizationId: number, id: number, name: string) {
  return apiRequest(path(organizationId, `/${id}`), {
    method: "PATCH",
    body: { name },
  });
}

export function deleteTag(organizationId: number, id: number) {
  return apiRequest(path(organizationId, `/${id}`), { method: "DELETE" });
}

export function updateFileTags(
  organizationId: number,
  input: { itemIds: number[]; addTagIds: number[]; removeTagIds: number[] },
) {
  return apiRequest(
    `/api/v1/organizations/${organizationId}/drive_items/bulk_update_tags`,
    {
      method: "POST",
      body: {
        drive_item_ids: input.itemIds,
        add_tag_ids: input.addTagIds,
        remove_tag_ids: input.removeTagIds,
      },
    },
  );
}

// タグの変更は、タグの一覧と件数だけでなく、ファイルに表示しているタグとタグ検索の結果も変える。
export function useInvalidateTags(organizationId: number | null) {
  const client = useQueryClient();
  return useCallback(
    () =>
      Promise.all([
        client.invalidateQueries({ queryKey: tagKeys.all(organizationId) }),
        client.invalidateQueries({ queryKey: driveKeys.all(organizationId) }),
      ]),
    [client, organizationId],
  );
}

// 特定のタグの検索条件。tag_id が一致の条件で、q は検索欄に出す名前。改名後に開いた古い URL でも、同じタグを検索できる。
export function tagSearchParams(tag: TagName) {
  return new URLSearchParams({
    target: "tag",
    tag_id: String(tag.id),
    q: tag.name,
    scope: "organization",
  });
}
