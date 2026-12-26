import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";

import { contactLabel } from "../../auth/contactLabel";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { useToast } from "../../components/ToastProvider";
import { useState } from "react";
import { adminKeys, adminUiPath, fetchUser, suspendUser, unsuspendUser } from "../api";
import {
  AdminFrame,
  DetailList,
  QueryState,
  errorMessage,
} from "../components/AdminScaffold";

export function AdminUserDetailPage() {
  const params = useParams();
  const id = Number(params.userId);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: adminKeys.user(id),
    queryFn: () => fetchUser(id),
    enabled: Number.isFinite(id),
  });
  const mutation = useMutation({
    mutationFn: () => (query.data?.suspended ? unsuspendUser(id) : suspendUser(id)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: adminKeys.user(id),
      });
      setConfirmOpen(false);
      toast.show({ tone: "success", message: "ユーザー状態を更新しました。" });
    },
    onError: (error) => toast.show({ tone: "danger", message: errorMessage(error) }),
  });
  return (
    <AdminFrame
      title="ユーザー詳細"
      actions={
        <>
          <Link to={adminUiPath("/users")}>一覧へ戻る</Link>
          <Link to={adminUiPath(`/users/${id}/edit`)}>編集</Link>
        </>
      }
    >
      <QueryState query={query}>
        {(user) => (
          <>
            <DetailList
              items={[
                { label: "ID", value: user.id },
                { label: "メールアドレス", value: user.email ?? "未登録" },
                ...(user.discord_username
                  ? [{ label: "Discord", value: `@${user.discord_username}` }]
                  : []),
                { label: "名前", value: user.name ?? user.display_name },
                {
                  label: "システム権限",
                  value:
                    (user.system_admin ?? user.role === "system_admin")
                      ? "システム管理者"
                      : "一般ユーザー",
                },
                {
                  label: "登録時の組織",
                  value: user.organization_name ?? user.organization_id,
                },
                { label: "状態", value: user.suspended ? "停止中" : "有効" },
              ]}
            />
            <Button
              type="button"
              variant={user.suspended ? "secondary" : "danger"}
              onClick={() => setConfirmOpen(true)}
            >
              {user.suspended ? "停止解除" : "停止"}
            </Button>
            <ConfirmDialog
              open={confirmOpen}
              title={user.suspended ? "停止解除" : "ユーザー停止"}
              message={`${contactLabel(user)} のアカウント全体の状態を変更しますか？`}
              confirmLabel={user.suspended ? "停止解除" : "停止"}
              danger={!user.suspended}
              loading={mutation.isPending}
              onConfirm={() => mutation.mutate()}
              onClose={() => setConfirmOpen(false)}
            />
          </>
        )}
      </QueryState>
    </AdminFrame>
  );
}
