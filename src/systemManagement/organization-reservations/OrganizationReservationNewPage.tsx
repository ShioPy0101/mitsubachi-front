import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";

import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { useToast } from "../../components/ToastProvider";
import { fetchPolicies, policyKeys, policySummary } from "../ai-usage-policies/api";
import { AdminFrame, QueryState, errorMessage } from "../components/AdminScaffold";
import { createReservation, defaultOrganizationName, reservationKeys } from "./api";
import { InviteFields, inviteInput } from "./InviteFields";

export function OrganizationReservationNewPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const client = useQueryClient();
  const policies = useQuery({ queryKey: policyKeys.all, queryFn: fetchPolicies });
  const create = useMutation({
    mutationFn: createReservation,
    onSuccess: async (reservation) => {
      client.setQueryData(reservationKeys.detail(reservation.id), reservation);
      await client.invalidateQueries({ queryKey: reservationKeys.all });
      toast.show({ tone: "success", message: "予約を作成しました。" });
      void navigate(`/system-admin/organization-reservations/${reservation.id}`, {
        replace: true,
      });
    },
  });
  return (
    <AdminFrame
      title="組織作成予約の追加"
      actions={
        <Link
          className="button button-ghost"
          to="/system-admin/organization-reservations"
        >
          予約一覧へ戻る
        </Link>
      }
    >
      <QueryState query={policies}>
        {({ data }) => (
          <form
            className="form-stack admin-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const text = (name: string) => {
                const value = form.get(name);
                return typeof value === "string" ? value.trim() : "";
              };
              create.mutate({
                admin_name: text("admin_name"),
                ...(text("organization_name")
                  ? { organization_name: text("organization_name") }
                  : {}),
                ai_usage_policy_id: Number(text("ai_usage_policy_id")),
                audio_only_uploads: form.has("audio_only_uploads"),
                ...inviteInput(event.currentTarget),
              });
            }}
          >
            <label className="field">
              <span>管理用の名称</span>
              <input name="admin_name" required pattern=".*\S.*" />
              <small className="field-hint">
                システム管理画面だけに表示します。招待された人には見えません。
              </small>
            </label>
            <label className="field">
              <span>最初の組織名（任意）</span>
              <input name="organization_name" placeholder={defaultOrganizationName} />
              <small className="field-hint">
                空欄なら、作成した人の表示名から「〇〇の組織」になります。作成した後に組織管理画面で変更できます。
              </small>
            </label>
            <label className="field">
              <span>AI利用ポリシー</span>
              <select
                name="ai_usage_policy_id"
                defaultValue={data.find(({ default_policy }) => default_policy)?.id}
              >
                {data.map((policy) => (
                  <option key={policy.id} value={policy.id}>
                    {policy.name}（{policySummary(policy)}）
                  </option>
                ))}
              </select>
              <small className="field-hint">
                利用できるAI機能と保存容量は、組織を作成した時点のポリシーの内容で決まります。
              </small>
            </label>
            <label className="checkbox-field">
              <input type="checkbox" name="audio_only_uploads" />
              <span>アップロードを音声ファイルだけに制限する</span>
            </label>
            <InviteFields />
            {create.isError && <ErrorState message={errorMessage(create.error)} />}
            <Button type="submit" loading={create.isPending}>
              予約して招待コードを発行
            </Button>
          </form>
        )}
      </QueryState>
    </AdminFrame>
  );
}
