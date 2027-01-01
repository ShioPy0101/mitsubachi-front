import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useContext } from "react";
import { z } from "zod";

import { apiRequest } from "../api/client";
import { ApiError } from "../api/errors";
import { AuthContext } from "../auth/AuthContext";

const response = z.object({
  data: z.object({
    audio_only_uploads: z.boolean(),
    force_mp3_uploads: z.boolean().default(false),
  }),
});
export const uploadPolicyKey = (organizationId: number | null) =>
  ["organization-upload-policy", organizationId] as const;

const uploadPolicyQuery = (organizationId: number | null, userId?: number) =>
  queryOptions({
    queryKey: [...uploadPolicyKey(organizationId), userId],
    queryFn: async ({ signal }) =>
      response.parse(
        await apiRequest(`/api/v1/organizations/${organizationId}/upload_policy`, {
          signal,
        }),
      ).data,
  });

export function useOrganizationUploadPolicy(organizationId: number | null) {
  const auth = useContext(AuthContext);
  return useQuery({
    ...uploadPolicyQuery(organizationId, auth?.user?.id),
    enabled: organizationId !== null && auth?.status === "authenticated",
    refetchOnWindowFocus: "always",
  });
}

// 送信の直前に使う。未取得のまま「強制なし」とみなすと、大きな WAV を送り切った後で拒まれるため、
// 取得できるまで待ち、取得できなければ送信させない。
export function useForcedMp3Policy(organizationId: number | null) {
  const client = useQueryClient();
  const userId = useContext(AuthContext)?.user?.id;
  const resolve = useCallback(async () => {
    if (organizationId === null) return false;
    try {
      const policy = await client.fetchQuery({
        ...uploadPolicyQuery(organizationId, userId),
        // 取得済みの値を使い、invalidate された後だけ取り直す。
        staleTime: Infinity,
      });
      return policy.force_mp3_uploads;
    } catch (error) {
      throw new Error(
        "アップロードの設定を確認できませんでした。通信状況を確認して再試行してください。",
        { cause: error },
      );
    }
  }, [client, organizationId, userId]);
  // 画面を開いた後に強制へ変わっていたら、再試行で変換されるように取り直す。
  const handleRejection = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.code === "mp3_upload_required")
        void client.invalidateQueries({ queryKey: uploadPolicyKey(organizationId) });
    },
    [client, organizationId],
  );
  return { resolve, handleRejection };
}

export async function fetchSystemUploadPolicy(
  organizationId: number,
  audioOnly?: boolean,
) {
  const options =
    audioOnly === undefined
      ? {}
      : {
          method: "PATCH",
          body: { audio_only_uploads: audioOnly },
        };
  return response.parse(
    await apiRequest(
      `/api/v1/system_admin/organizations/${organizationId}/upload_policy`,
      options,
    ),
  ).data;
}
