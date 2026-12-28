import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { contactLabel } from "../../auth/contactLabel";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { formatDateTime } from "../../components/auditFormat";
import { useToast } from "../../components/ToastProvider";
import {
  AdminFrame,
  DetailList,
  PaginatedState,
  QueryState,
  adminQueryString,
  errorMessage,
} from "../components/AdminScaffold";
import { InviteLinks } from "../organizations/InviteLinks";
import {
  changeRemainingUses,
  fetchSignupLink,
  fetchSignupLinkOrganizations,
  formatRemainingUses,
  registrationMethods,
  revokeSignupLink,
  signupLinkKeys,
  signupLinkStatuses,
  type SignupLink,
} from "./api";
import { ReferralRouteDetails } from "./ReferralRouteDetails";
import { RemainingUsesFields, remainingUsesInput } from "./RemainingUsesFields";

export function OrganizationSignupLinkDetailPage() {
  const id = Number(useParams().signupLinkId);
  const query = useQuery({
    queryKey: signupLinkKeys.detail(id),
    queryFn: () => fetchSignupLink(id),
    enabled: Number.isSafeInteger(id) && id > 0,
  });
  return (
    <QueryState query={query}>
      {(link) => (
        <AdminFrame
          title={link.admin_name}
          actions={
            <Link
              className="button button-ghost"
              to="/system-admin/organization-signup-links"
            >
              リンク一覧へ戻る
            </Link>
          }
        >
          <DetailList
            items={[
              { label: "状態", value: signupLinkStatuses[link.status] },
              {
                label: "残り利用可能回数",
                value: formatRemainingUses(link.remaining_uses),
              },
              {
                label: "累計利用回数",
                value: `${link.used_count.toLocaleString("ja-JP")}回`,
              },
              {
                label: "登録方法",
                value: registrationMethods[link.registration_method],
              },
              { label: "AI利用ポリシー", value: link.ai_usage_policy.name },
              {
                label: "アップロード",
                value: link.audio_only_uploads ? "音声ファイルだけ" : "すべての形式",
              },
              {
                label: "有効期限",
                value: link.expires_at ? formatDateTime(link.expires_at) : "期限なし",
              },
              {
                label: "発行",
                value: `${formatDateTime(link.created_at)}（${link.created_by.display_name}）`,
              },
              ...(link.revoked_at
                ? [{ label: "無効化した日時", value: formatDateTime(link.revoked_at) }]
                : []),
            ]}
          />
          {/* 残り0回は回数を足すと同じ URL で再開するので、URL を見せ続ける。 */}
          {(link.status === "active" || link.status === "exhausted") && (
            <section className="settings-section" aria-labelledby="signup-link-url">
              <h3 id="signup-link-url">招待URL</h3>
              {link.status === "exhausted" && (
                <p>
                  残り0回のため停止しています。回数を追加すると、同じURLのまま再開します。
                </p>
              )}
              <InviteLinks code={link.code} />
            </section>
          )}
          {link.status !== "revoked" && <LinkActions link={link} />}
          <CreatedOrganizations id={link.id} />
        </AdminFrame>
      )}
    </QueryState>
  );
}

function LinkActions({ link }: { link: SignupLink }) {
  const client = useQueryClient();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const saved = (message: string) => async (updated: SignupLink) => {
    client.setQueryData(signupLinkKeys.detail(updated.id), updated);
    await client.invalidateQueries({ queryKey: signupLinkKeys.all });
    toast.show({ tone: "success", message });
  };
  // 表示した後に登録が進んでいることがあるので、失敗したら最新の残り回数を読み直す。
  const onError = () => void client.invalidateQueries({ queryKey: signupLinkKeys.all });
  const change = useMutation({
    mutationFn: ({
      remaining,
      version,
    }: {
      remaining: number | null;
      version: number;
    }) =>
      changeRemainingUses(link.id, {
        remaining_uses: remaining,
        lock_version: version,
      }),
    onSuccess: saved("残り利用可能回数を変更しました。"),
    onError,
  });
  const revoke = useMutation({
    mutationFn: () => revokeSignupLink(link.id),
    onSuccess: saved("招待リンクを無効化しました。"),
    onError,
    onSettled: () => setConfirming(false),
  });
  const error = change.error ?? revoke.error;
  return (
    <>
      <section className="settings-section" aria-labelledby="signup-link-uses">
        <h3 id="signup-link-uses">残り利用可能回数の変更</h3>
        <p>
          累計利用回数は変わりません。一時的に止めるときは、0にしてください。変更は操作履歴に残ります。
        </p>
        {/* 版が変わったら入力欄も最新の値で作り直す。画面の値と送る版がずれると、見ていない登録を打ち消してしまう。 */}
        <form
          key={link.lock_version}
          className="form-stack admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            change.mutate({
              remaining: remainingUsesInput(event.currentTarget),
              version: link.lock_version,
            });
          }}
        >
          <RemainingUsesFields defaultValue={link.remaining_uses} minimum={0} />
          <Button
            type="submit"
            variant="secondary"
            loading={change.isPending}
            disabled={revoke.isPending}
          >
            残り回数を変更
          </Button>
        </form>
      </section>
      <section className="settings-section" aria-labelledby="signup-link-revoke">
        <h3 id="signup-link-revoke">招待リンクの無効化</h3>
        <p>新しい登録を止めます。元に戻せません。作成済みの組織には影響しません。</p>
        <div className="settings-actions">
          <Button
            type="button"
            variant="danger"
            disabled={change.isPending}
            onClick={() => setConfirming(true)}
          >
            無効化する
          </Button>
        </div>
      </section>
      {error && <p role="alert">{errorMessage(error)}</p>}
      <ConfirmDialog
        open={confirming}
        title="招待リンクの無効化"
        message={`「${link.admin_name}」を無効化しますか？元に戻せません。作成済みの組織には影響しません。`}
        confirmLabel="無効化する"
        danger
        loading={revoke.isPending}
        onConfirm={() => revoke.mutate()}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}

function CreatedOrganizations({ id }: { id: number }) {
  const [params] = useSearchParams();
  const queryString = adminQueryString(params);
  const query = useQuery({
    queryKey: signupLinkKeys.organizations(id, queryString),
    queryFn: () => fetchSignupLinkOrganizations(id, queryString),
  });
  return (
    <section className="settings-section" aria-labelledby="signup-link-organizations">
      <h3 id="signup-link-organizations">このリンクから作成された組織</h3>
      <p>
        登録経路の識別子と日時は利用者のブラウザから届いた値で、正しいとは限りません。同じ識別子は同じ紹介リンクから伝わったことを示しますが、誰がコピーしたかは特定できません。
      </p>
      <PaginatedState query={query}>
        {({ data }) => (
          <div
            className="admin-table-scroll"
            role="region"
            aria-label="作成された組織の一覧"
            tabIndex={0}
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col" className="admin-table-primary">
                    組織
                  </th>
                  <th scope="col">登録者</th>
                  <th scope="col">メールアドレス・X</th>
                  <th scope="col">登録経路</th>
                  <th scope="col">作成日時</th>
                </tr>
              </thead>
              <tbody>
                {data.map((organization) => (
                  <tr key={organization.id}>
                    <td>
                      <Link
                        className="admin-table-link"
                        to={`/system-admin/organizations/${organization.id}`}
                      >
                        {organization.name}
                      </Link>
                    </td>
                    <td>{organization.registrant.display_name}</td>
                    <td>{contactLabel(organization.registrant)}</td>
                    <td>
                      <ReferralRouteDetails route={organization.referral_route} />
                    </td>
                    <td>{formatDateTime(organization.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PaginatedState>
    </section>
  );
}
