import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { QueryState } from "../components/ManagementScaffold";
import { apiRequest } from "../api/client";
import {
  aiMembershipSettingsKey,
  invalidateAudioPreferences,
} from "./audioPreferences";
import { useToast } from "../components/ToastProvider";

const fields = {
  enabled: "AI素材整理の利用",
  can_upload: "音声アップロード",
  can_split: "音声分割",
  can_analyze: "AI解析",
};
type Permission = keyof typeof fields;
const permissions = z.object({
  enabled: z.boolean(),
  can_upload: z.boolean(),
  can_split: z.boolean(),
  can_analyze: z.boolean(),
});
const schema = z.object({ data: z.object({ permissions, available: permissions }) });

export function AiMembershipSettings({
  organizationId,
  userId,
}: {
  organizationId: number;
  userId: number;
}) {
  const toast = useToast();
  const client = useQueryClient();
  const key = [...aiMembershipSettingsKey(organizationId), userId] as const;
  const path = `/api/v1/system_admin/organizations/${organizationId}/members/${userId}/ai_material_settings`;
  const query = useQuery({
    queryKey: key,
    queryFn: async () => schema.parse(await apiRequest<unknown>(path)).data,
  });
  const update = useMutation({
    mutationFn: async (changed: Partial<Record<Permission, boolean>>) =>
      schema.parse(await apiRequest<unknown>(path, { method: "PATCH", body: changed }))
        .data,
    onSuccess: (value) => {
      client.setQueryData(key, value);
      void invalidateAudioPreferences(client, organizationId, userId);
    },
    onError: (error) => toast.show({ tone: "danger", message: error.message }),
  });

  return (
    <section className="settings-section" aria-labelledby="ai-membership-title">
      <h3 id="ai-membership-title">AI素材整理の利用権限</h3>
      <QueryState query={query}>
        {({ permissions: current, available }) => (
          <fieldset className="form-group" disabled={update.isPending}>
            <legend>この組織での権限</legend>
            {(Object.keys(fields) as Permission[]).map((permission) => (
              <label key={permission} className="checkbox-field">
                <input
                  type="checkbox"
                  checked={current[permission]}
                  disabled={!available[permission] && !current[permission]}
                  onChange={(event) =>
                    update.mutate({ [permission]: event.target.checked })
                  }
                />
                <span>{fields[permission]}</span>
              </label>
            ))}
          </fieldset>
        )}
      </QueryState>
    </section>
  );
}
