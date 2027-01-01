import { useQuery } from "@tanstack/react-query";
import { useContext } from "react";
import { z } from "zod";

import { apiRequest } from "../api/client";
import { AuthContext } from "../auth/AuthContext";

const response = z.object({
  data: z.object({
    audio_only_uploads: z.boolean(),
    force_mp3_uploads: z.boolean().default(false),
  }),
});
export const uploadPolicyKey = (organizationId: number | null) =>
  ["organization-upload-policy", organizationId] as const;

export function useOrganizationUploadPolicy(organizationId: number | null) {
  const auth = useContext(AuthContext);
  return useQuery({
    queryKey: [...uploadPolicyKey(organizationId), auth?.user?.id],
    queryFn: async ({ signal }) =>
      response.parse(
        await apiRequest(`/api/v1/organizations/${organizationId}/upload_policy`, {
          signal,
        }),
      ).data,
    enabled: organizationId !== null && auth?.status === "authenticated",
    refetchOnWindowFocus: "always",
  });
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
