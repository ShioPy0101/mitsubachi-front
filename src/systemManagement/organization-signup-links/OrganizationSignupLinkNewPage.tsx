import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useXTwitterAvailability } from "../../auth/useXTwitter";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { useToast } from "../../components/ToastProvider";
import {
  fetchPolicies,
  policyKeys,
  policySummary,
  type Policy,
} from "../ai-usage-policies/api";
import { AdminFrame, QueryState, errorMessage } from "../components/AdminScaffold";
import {
  createSignupLink,
  registrationMethods,
  signupLinkKeys,
  type SignupLink,
} from "./api";
import { RemainingUsesFields, remainingUsesInput } from "./RemainingUsesFields";

export function OrganizationSignupLinkNewPage() {
  const policies = useQuery({ queryKey: policyKeys.all, queryFn: fetchPolicies });
  return (
    <AdminFrame
      title="セルフサービス招待リンクの発行"
      actions={
        <Link
          className="button button-ghost"
          to="/system-admin/organization-signup-links"
        >
          リンク一覧へ戻る
        </Link>
      }
    >
      <QueryState query={policies}>
        {({ data }) => <SignupLinkForm policies={data} />}
      </QueryState>
    </AdminFrame>
  );
}

function SignupLinkForm({ policies }: { policies: Policy[] }) {
  const navigate = useNavigate();
  const toast = useToast();
  const client = useQueryClient();
  const [policyId, setPolicyId] = useState(
    (policies.find(({ default_policy }) => default_policy) ?? policies[0])?.id,
  );
  const [registrationMethod, setRegistrationMethod] =
    useState<SignupLink["registration_method"]>("any");
  const xTwitterAvailable = useXTwitterAvailability();
  const policy = policies.find(({ id }) => id === policyId);
  const create = useMutation({
    mutationFn: createSignupLink,
    onSuccess: async (link) => {
      client.setQueryData(signupLinkKeys.detail(link.id), link);
      await client.invalidateQueries({ queryKey: signupLinkKeys.all });
      toast.show({ tone: "success", message: "招待リンクを発行しました。" });
      void navigate(`/system-admin/organization-signup-links/${link.id}`, {
        replace: true,
      });
    },
  });
  return (
    <form
      className="form-stack admin-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (policyId === undefined) return;
        const form = new FormData(event.currentTarget);
        const name = form.get("admin_name");
        const expiresAt = form.get("expires_at");
        create.mutate({
          admin_name: typeof name === "string" ? name.trim() : "",
          ai_usage_policy_id: policyId,
          audio_only_uploads: form.has("audio_only_uploads"),
          registration_method: registrationMethod,
          remaining_uses: remainingUsesInput(event.currentTarget),
          ...(typeof expiresAt === "string" && expiresAt
            ? { expires_at: new Date(expiresAt).toISOString() }
            : {}),
        });
      }}
    >
      <p>発行後に変更できるのは、残り利用可能回数だけです。</p>
      <label className="field">
        <span>管理用の名称</span>
        <input name="admin_name" required maxLength={100} pattern=".*\S.*" />
        <small className="field-hint">
          システム管理画面だけに表示します。登録する人には見えません。
        </small>
      </label>
      <label className="field">
        <span>AI利用ポリシー</span>
        <select
          value={policyId}
          onChange={(event) => setPolicyId(Number(event.target.value))}
        >
          {policies.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}（{policySummary(item)}）
            </option>
          ))}
        </select>
        <small className="field-hint">
          設定値はコピーせず、このポリシーを参照します。ポリシーを変更すると、作成済みの組織にも反映されます。
        </small>
      </label>
      {policy && isUnlimited(policy) && (
        <p className="notice-panel" role="status">
          このポリシーには、AI利用量か保存容量の上限がありません。公開するリンクでは、上限のあるポリシーを選ぶことをおすすめします。
        </p>
      )}
      <label className="field">
        <span>登録方法</span>
        <select
          value={registrationMethod}
          onChange={(event) =>
            setRegistrationMethod(
              event.target.value as SignupLink["registration_method"],
            )
          }
        >
          {Object.entries(registrationMethods).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <small className="field-hint">
          新規登録だけを制限します。登録済みの利用者のログイン方法には影響しません。
        </small>
      </label>
      {registrationMethod === "x_twitter" && xTwitterAvailable === false && (
        <p className="notice-panel" role="status">
          サーバーにXの認証情報が設定されていないため、設定するまでこのリンクからは登録できません。
        </p>
      )}
      <label className="checkbox-field">
        <input type="checkbox" name="audio_only_uploads" />
        <span>アップロードを音声ファイルだけに制限する</span>
      </label>
      <RemainingUsesFields defaultValue={10} minimum={1} />
      <label className="field">
        <span>有効期限（任意）</span>
        <input type="datetime-local" name="expires_at" />
        <small className="field-hint">空欄なら、期限はありません。</small>
      </label>
      {create.isError && <ErrorState message={errorMessage(create.error)} />}
      <Button type="submit" loading={create.isPending}>
        招待リンクを発行
      </Button>
    </form>
  );
}

const isUnlimited = (policy: Policy) =>
  (policy.ai_enabled && !policy.usage_limits_enabled) ||
  policy.storage_limit_bytes == null;
