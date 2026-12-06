import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { QueryState } from "../admin/components/AdminScaffold";
import { apiRequest } from "../api/client";
import { useToast } from "../components/ToastProvider";
import { useOrganizationFlags } from "../featureFlags/api";

const fields = {
  enabled: "AI素材管理の利用",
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
  const flags = useOrganizationFlags(organizationId);
  const provided = flags.data?.flags.ai_material_management === true;
  const toast = useToast();
  const client = useQueryClient();
  const key = ["ai-membership-settings", organizationId, userId] as const;
  const path = `/api/v1/organizations/${organizationId}/admin/users/${userId}/ai_material_settings`;
  const query = useQuery({
    queryKey: key,
    enabled: provided,
    queryFn: async () => schema.parse(await apiRequest<unknown>(path)).data,
  });
  const update = useMutation({
    mutationFn: async (changed: Partial<Record<Permission, boolean>>) =>
      schema.parse(await apiRequest<unknown>(path, { method: "PATCH", body: changed }))
        .data,
    onSuccess: (value) => {
      client.setQueryData(key, value);
      void client.invalidateQueries({ queryKey: ["organization-feature-flags"] });
    },
    onError: (error) => toast.show({ tone: "danger", message: error.message }),
  });
  if (!provided) return null;

  return (
    <section className="admin-section" aria-labelledby="ai-membership-title">
      <h2 id="ai-membership-title">AI素材管理の利用権限</h2>
      <QueryState query={query}>
        {({ permissions: current, available }) => (
          <fieldset disabled={update.isPending}>
            <legend>この組織での権限</legend>
            {(Object.keys(fields) as Permission[]).map((permission) => (
              <label key={permission} className="field">
                <span>{fields[permission]}</span>
                <input
                  type="checkbox"
                  checked={current[permission]}
                  disabled={!available[permission] && !current[permission]}
                  onChange={(event) =>
                    update.mutate({ [permission]: event.target.checked })
                  }
                />
              </label>
            ))}
          </fieldset>
        )}
      </QueryState>
    </section>
  );
}
