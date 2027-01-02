import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { invalidateAllAudioPreferences } from "../../aiMaterials/audioPreferences";
import { apiRequest } from "../../api/client";
import { Button } from "../../components/Button";
import { QueryState } from "../../components/ManagementScaffold";
import { useToast } from "../../components/ToastProvider";
import { adminKeys } from "../api";

const schema = z.object({
  data: z.object({ offline_transcripts_allowed: z.boolean() }),
});

async function requestPolicy(organizationId: number, allowed?: boolean) {
  return schema.parse(
    await apiRequest(
      `/api/v1/system_admin/organizations/${organizationId}/offline_policy`,
      allowed === undefined
        ? {}
        : { method: "PATCH", body: { offline_transcripts_allowed: allowed } },
    ),
  ).data;
}

export function OrganizationOfflinePolicy({
  organizationId,
}: {
  organizationId: number;
}) {
  const toast = useToast();
  const client = useQueryClient();
  const key = [...adminKeys.organization(organizationId), "offline-policy"];
  const query = useQuery({
    queryKey: key,
    queryFn: () => requestPolicy(organizationId),
  });
  const save = useMutation({
    mutationFn: (allowed: boolean) => requestPolicy(organizationId, allowed),
    onSuccess: async (updated) => {
      client.setQueryData(key, updated);
      await invalidateAllAudioPreferences(client);
      toast.show({
        tone: "success",
        message: "オフライン保存ポリシーを保存しました。",
      });
    },
    onError: (error) => toast.show({ tone: "danger", message: error.message }),
  });

  return (
    <section className="settings-section" aria-labelledby="offline-policy-title">
      <h3 id="offline-policy-title">オフライン保存ポリシー</h3>
      <QueryState query={query}>
        {({ offline_transcripts_allowed }) => (
          <form
            className="form-stack admin-form"
            key={String(offline_transcripts_allowed)}
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get("offline");
              save.mutate(value === "allowed");
            }}
          >
            <label className="field">
              <span>文字起こしのメンバーの端末への保存</span>
              <select
                name="offline"
                defaultValue={offline_transcripts_allowed ? "allowed" : "forbidden"}
              >
                <option value="forbidden">禁止する</option>
                <option value="allowed">許可する</option>
              </select>
            </label>
            <p className="field-hint">
              許可すると、メンバーは自分の端末の設定で有効にできます。禁止に戻すと、端末が次に通信したときに消えます。通信しない端末でも、最後の確認から14日を過ぎると読めなくなります。
            </p>
            <div className="settings-actions">
              <Button type="submit" loading={save.isPending}>
                オフライン保存ポリシーを保存
              </Button>
            </div>
          </form>
        )}
      </QueryState>
    </section>
  );
}
