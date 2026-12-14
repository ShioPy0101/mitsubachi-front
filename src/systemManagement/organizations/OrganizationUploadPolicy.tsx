import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "../../components/Button";
import { QueryState } from "../../components/ManagementScaffold";
import { useToast } from "../../components/ToastProvider";
import {
  fetchSystemUploadPolicy,
  uploadPolicyKey,
} from "../../organization/uploadPolicy";
import { adminKeys } from "../api";

export function OrganizationUploadPolicy({
  organizationId,
}: {
  organizationId: number;
}) {
  const toast = useToast();
  const client = useQueryClient();
  const key = [...adminKeys.organization(organizationId), "upload-policy"];
  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchSystemUploadPolicy(organizationId),
  });
  const save = useMutation({
    mutationFn: (audioOnly: boolean) =>
      fetchSystemUploadPolicy(organizationId, audioOnly),
    onSuccess: async (updated) => {
      client.setQueryData(key, updated);
      await client.invalidateQueries({ queryKey: uploadPolicyKey(organizationId) });
      toast.show({ tone: "success", message: "アップロードポリシーを保存しました。" });
    },
    onError: (error) => toast.show({ tone: "danger", message: error.message }),
  });

  return (
    <section className="settings-section" aria-labelledby="upload-policy-title">
      <h3 id="upload-policy-title">アップロードポリシー</h3>
      <QueryState query={query}>
        {({ audio_only_uploads }) => (
          <form
            className="form-stack admin-form"
            key={String(audio_only_uploads)}
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get("upload_formats");
              if (typeof value === "string") save.mutate(value === "audio");
            }}
          >
            <label className="field">
              <span>通常アップロードで許可するファイル形式</span>
              <select
                name="upload_formats"
                defaultValue={audio_only_uploads ? "audio" : "all"}
              >
                <option value="all">すべてのファイル形式</option>
                <option value="audio">対応する音声形式のみ（MP3・WAV・FLAC）</option>
              </select>
            </label>
            <div className="settings-actions">
              <Button type="submit" loading={save.isPending}>
                アップロードポリシーを保存
              </Button>
            </div>
          </form>
        )}
      </QueryState>
    </section>
  );
}
