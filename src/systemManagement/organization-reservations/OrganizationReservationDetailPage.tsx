import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { formatDateTime } from "../../components/auditFormat";
import { useToast } from "../../components/ToastProvider";
import {
  AdminFrame,
  DetailList,
  QueryState,
  errorMessage,
} from "../components/AdminScaffold";
import { InviteLinks } from "../organizations/InviteLinks";
import {
  cancelReservation,
  defaultOrganizationName,
  fetchReservation,
  inviteStatuses,
  reissueInvite,
  reservationKeys,
  reservationStatuses,
  type OrganizationReservation,
} from "./api";
import { InviteFields, inviteInput } from "./InviteFields";

export function OrganizationReservationDetailPage() {
  const id = Number(useParams().reservationId);
  const query = useQuery({
    queryKey: reservationKeys.detail(id),
    queryFn: () => fetchReservation(id),
    enabled: Number.isSafeInteger(id) && id > 0,
  });
  return (
    <QueryState query={query}>
      {(reservation) => (
        <AdminFrame
          title={reservation.admin_name}
          actions={
            <Link
              className="button button-ghost"
              to="/system-admin/organization-reservations"
            >
              予約一覧へ戻る
            </Link>
          }
        >
          <DetailList
            items={[
              { label: "状態", value: reservationStatuses[reservation.status] },
              {
                label: "最初の組織名",
                value: reservation.organization_name ?? defaultOrganizationName,
              },
              { label: "AI利用ポリシー", value: reservation.ai_usage_policy.name },
              {
                label: "アップロード",
                value: reservation.audio_only_uploads
                  ? "音声ファイルだけ"
                  : "すべての形式",
              },
              { label: "予約日時", value: formatDateTime(reservation.created_at) },
              ...(reservation.organization
                ? [
                    {
                      label: "作成された組織",
                      value: (
                        <Link
                          to={`/system-admin/organizations/${reservation.organization.id}`}
                        >
                          {reservation.organization.name}
                        </Link>
                      ),
                    },
                  ]
                : []),
              ...(reservation.completed_at
                ? [
                    {
                      label: "作成日時",
                      value: formatDateTime(reservation.completed_at),
                    },
                  ]
                : []),
              ...(reservation.cancelled_at
                ? [
                    {
                      label: "取り消した日時",
                      value: formatDateTime(reservation.cancelled_at),
                    },
                  ]
                : []),
            ]}
          />
          <InviteSection reservation={reservation} />
          {reservation.status === "pending" && (
            <PendingActions reservation={reservation} />
          )}
        </AdminFrame>
      )}
    </QueryState>
  );
}

function InviteSection({ reservation }: { reservation: OrganizationReservation }) {
  const { invite } = reservation;
  if (!invite) return null;
  // 使えないコードの URL は配らせない。
  const usable = invite.status === "unused" || invite.status === "verifying";
  return (
    <section className="settings-section" aria-labelledby="reservation-invite-title">
      <h3 id="reservation-invite-title">招待コード</h3>
      <DetailList
        items={[
          { label: "状態", value: inviteStatuses[invite.status] },
          { label: "招待コード", value: <code>{invite.code}</code> },
          { label: "招待先", value: invite.email ?? "指定なし" },
          { label: "有効期限", value: formatDateTime(invite.expires_at) },
        ]}
      />
      {usable && <InviteLinks code={invite.code} />}
    </section>
  );
}

function PendingActions({ reservation }: { reservation: OrganizationReservation }) {
  const client = useQueryClient();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const saved = (message: string) => async (updated: OrganizationReservation) => {
    client.setQueryData(reservationKeys.detail(updated.id), updated);
    await client.invalidateQueries({ queryKey: reservationKeys.all });
    toast.show({ tone: "success", message });
  };
  // 開いている間に作成が完了していることがあるので、失敗したら今の状態を読み直す。
  const onError = () =>
    void client.invalidateQueries({ queryKey: reservationKeys.all });
  const reissue = useMutation({
    mutationFn: (form: HTMLFormElement) =>
      reissueInvite(reservation.id, inviteInput(form)),
    onSuccess: saved("新しい招待コードを発行しました。"),
    onError,
  });
  const cancel = useMutation({
    mutationFn: () => cancelReservation(reservation.id),
    onSuccess: saved("予約を取り消しました。"),
    onError,
    onSettled: () => setConfirming(false),
  });
  const error = reissue.error ?? cancel.error;
  return (
    <>
      <section className="settings-section" aria-labelledby="reservation-reissue-title">
        <h3 id="reservation-reissue-title">招待コードの再発行</h3>
        <p>新しいコードを発行すると、今のコードは使えなくなります。</p>
        <form
          className="form-stack admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            reissue.mutate(event.currentTarget);
          }}
        >
          <InviteFields />
          <Button
            type="submit"
            variant="secondary"
            loading={reissue.isPending}
            disabled={cancel.isPending}
          >
            招待コードを再発行
          </Button>
        </form>
      </section>
      <section className="settings-section" aria-labelledby="reservation-cancel-title">
        <h3 id="reservation-cancel-title">予約の取り消し</h3>
        <p>招待コードが使えなくなります。取り消した予約は元に戻せません。</p>
        <div className="settings-actions">
          <Button
            type="button"
            variant="danger"
            disabled={reissue.isPending}
            onClick={() => setConfirming(true)}
          >
            予約を取り消す
          </Button>
        </div>
      </section>
      {error && <p role="alert">{errorMessage(error)}</p>}
      <ConfirmDialog
        open={confirming}
        title="予約の取り消し"
        message={`「${reservation.admin_name}」の予約を取り消しますか？招待コードも使えなくなります。`}
        confirmLabel="取り消す"
        danger
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}
