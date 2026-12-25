import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Button } from "../../components/Button";
import { useToast } from "../../components/ToastProvider";
import {
  adminKeys,
  createOrganizationInvite,
  fetchOrganization,
  type OrganizationInvite,
} from "../api";
import {
  AdminFrame,
  DetailList,
  QueryState,
  errorMessage,
} from "../components/AdminScaffold";
import { formatDateTime } from "../components/logFormat";
import { directInviteUrl, lpInviteUrl, lpPages } from "./inviteUrls";

export function AdminOrganizationInviteNewPage() {
  const organizationId = Number(useParams().organizationId);
  const [expiresAt, setExpiresAt] = useState("");
  const [invite, setInvite] = useState<OrganizationInvite | null>(null);
  const toast = useToast();

  const query = useQuery({
    queryKey: adminKeys.organization(organizationId),
    queryFn: () => fetchOrganization(organizationId),
    enabled: Number.isFinite(organizationId),
  });
  const mutation = useMutation({
    mutationFn: createOrganizationInvite,
    onSuccess: (created) => {
      setInvite(created);
      toast.show({ tone: "success", message: "招待コードを発行しました。" });
    },
    onError: (error) => toast.show({ tone: "danger", message: errorMessage(error) }),
  });

  return (
    <AdminFrame
      title="招待コード発行"
      actions={
        <Link to={`/system-admin/organizations/${organizationId}`}>組織詳細へ戻る</Link>
      }
    >
      <QueryState query={query}>
        {(organization) => (
          <div className="system-admin-grid">
            <DetailList
              items={[
                { label: "対象組織", value: organization.name },
                { label: "組織ID", value: organization.id },
              ]}
            />
            <form
              className="form-stack admin-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (!expiresAt) return;
                mutation.mutate({
                  organizationId,
                  expiresAt: new Date(expiresAt).toISOString(),
                });
              }}
            >
              <label className="field">
                <span>有効期限</span>
                <input
                  type="datetime-local"
                  value={expiresAt}
                  onChange={(event) => setExpiresAt(event.target.value)}
                />
              </label>
              <Button type="submit" loading={mutation.isPending} disabled={!expiresAt}>
                発行
              </Button>
            </form>
            {invite ? <InviteResult invite={invite} /> : null}
          </div>
        )}
      </QueryState>
    </AdminFrame>
  );
}

function InviteResult({ invite }: { invite: OrganizationInvite }) {
  const toast = useToast();
  const [lpPath, setLpPath] = useState(lpPages[0].path);
  return (
    <section className="system-admin-panel" aria-labelledby="invite-result-title">
      <h3 id="invite-result-title">発行結果</h3>
      <DetailList
        items={[
          { label: "招待コード", value: <code>{invite.code}</code> },
          { label: "対象組織", value: invite.organization_name },
          { label: "有効期限", value: formatDateTime(invite.expires_at) },
          { label: "発行日時", value: formatDateTime(invite.created_at) },
        ]}
      />
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          void navigator.clipboard.writeText(invite.code).then(() => {
            toast.show({ tone: "success", message: "招待コードをコピーしました。" });
          });
        }}
      >
        コピー
      </Button>
      <InviteUrlField label="直接登録用URL" url={directInviteUrl(invite.code)} />
      <label className="field">
        <span>LP経由で開くページ</span>
        <select value={lpPath} onChange={(event) => setLpPath(event.target.value)}>
          {lpPages.map(({ path, name }) => (
            <option key={path} value={path}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <InviteUrlField label="LP経由URL" url={lpInviteUrl(invite.code, lpPath)} />
    </section>
  );
}

function InviteUrlField({ label, url }: { label: string; url: string }) {
  const toast = useToast();
  return (
    <>
      <label className="field">
        <span>{label}</span>
        <input type="url" readOnly value={url} />
      </label>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          void navigator.clipboard.writeText(url).then(
            () =>
              toast.show({ tone: "success", message: `${label}をコピーしました。` }),
            () =>
              toast.show({
                tone: "danger",
                message: `${label}欄から手動でコピーしてください。`,
              }),
          );
        }}
      >
        {label}をコピー
      </Button>
    </>
  );
}
