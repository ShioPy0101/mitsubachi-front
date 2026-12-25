import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { z } from "zod";
import { apiRequest } from "../api/client";
import { adminMetaSchema, driveItemSchema } from "../api/schemas";

const matchSchema = z.object({
  // 開くファイルの先頭からの位置。素材と元音声の違いはサーバーが解決している。
  start_ms: z.number().nonnegative(),
  end_ms: z.number().nonnegative(),
  text: z.string(),
  precise: z.boolean(),
});
const resultSchema = z.object({
  file: driveItemSchema,
  match_count: z.number(),
  matches: z.array(matchSchema),
});
const searchSchema = z.object({ data: z.array(resultSchema), meta: adminMetaSchema });
const matchesSchema = z.object({ data: z.array(matchSchema), meta: adminMetaSchema });

export type TranscriptMatch = z.infer<typeof matchSchema>;
export type TranscriptResult = z.infer<typeof resultSchema>;

const path = (organizationId: number, suffix: string) =>
  `/api/v1/organizations/${organizationId}/drive_items/${suffix}`;

// ファイルの改名・移動・削除は ["drive-items", 組織] をまとめて無効にするので、その下に置く。
const key = (organizationId: number | null) =>
  ["drive-items", organizationId, "transcript-search"] as const;

type Page = { meta: z.infer<typeof adminMetaSchema> };
const nextPage = ({ meta }: Page) =>
  meta.current_page < meta.total_pages ? meta.current_page + 1 : undefined;

export function useTranscriptSearch({
  organizationId,
  folderId,
  scope,
  query,
  enabled,
}: {
  organizationId: number | null;
  folderId: number | null;
  scope: "current" | "organization";
  query: string;
  enabled: boolean;
}) {
  return useInfiniteQuery({
    queryKey: [...key(organizationId), "files", { folderId, scope, query }],
    queryFn: async ({ pageParam, signal }) => {
      const params = new URLSearchParams({
        q: query,
        scope,
        page: String(pageParam),
        per_page: "20",
      });
      if (scope === "current" && folderId !== null)
        params.set("parent_id", String(folderId));
      return searchSchema.parse(
        await apiRequest(path(organizationId!, `transcript_search?${params}`), {
          signal,
        }),
      );
    },
    initialPageParam: 1,
    getNextPageParam: nextPage,
    enabled: enabled && organizationId !== null && query.length > 0,
  });
}

// 1 つのファイルの一致箇所の続き。1 ページ目は検索結果に入っているので、2 ページ目から読む。
export function useRemainingMatches(
  organizationId: number,
  itemId: number,
  query: string,
  enabled: boolean,
) {
  return useInfiniteQuery({
    queryKey: [...key(organizationId), "matches", { itemId, query }],
    queryFn: async ({ pageParam, signal }) => {
      const params = new URLSearchParams({ q: query, page: String(pageParam) });
      return matchesSchema.parse(
        await apiRequest(
          path(organizationId, `${itemId}/transcript_matches?${params}`),
          {
            signal,
          },
        ),
      );
    },
    initialPageParam: 2,
    getNextPageParam: nextPage,
    enabled,
  });
}

// 本文を直した後、検索結果と、同じ録音から分割した素材のプレビューを読み直す。
export function useInvalidateTranscripts(organizationId: number | null) {
  const client = useQueryClient();
  return useCallback(() => {
    void client.invalidateQueries({ queryKey: key(organizationId) });
    void client.invalidateQueries({
      queryKey: ["drive-item-audio-analysis", organizationId],
    });
  }, [client, organizationId]);
}

// サーバーの部分一致（大文字と小文字を区別しない）と同じところを強調するため、本文を分ける。
export function highlightParts(text: string, query: string) {
  const term = query.trim();
  if (!term) return [{ text, match: false }];
  const pattern = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  const parts: { text: string; match: boolean }[] = [];
  let end = 0;
  for (const found of text.matchAll(pattern)) {
    if (found.index > end)
      parts.push({ text: text.slice(end, found.index), match: false });
    parts.push({ text: found[0], match: true });
    end = found.index + found[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end), match: false });
  return parts;
}
