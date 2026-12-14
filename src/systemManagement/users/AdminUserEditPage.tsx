import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { Button } from "../../components/Button";
import { useToast } from "../../components/ToastProvider";
import { adminKeys, adminUiPath, fetchUser, updateUser, type AdminUser } from "../api";
import { AdminFrame, QueryState, errorMessage } from "../components/AdminScaffold";

export function AdminUserEditPage() {
  const params = useParams();
  const id = Number(params.userId);
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: adminKeys.user(id),
    queryFn: () => fetchUser(id),
    enabled: Number.isFinite(id),
  });
  const mutation = useMutation({
    mutationFn: updateUser,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: adminKeys.user(id),
      });
      toast.show({ tone: "success", message: "ユーザーを更新しました。" });
      void navigate(adminUiPath(`/users/${id}`), { replace: true });
    },
    onError: (error) => toast.show({ tone: "danger", message: errorMessage(error) }),
  });
  return (
    <AdminFrame title="ユーザー編集">
      <QueryState query={query}>
        {(user) => (
          <UserEditForm
            user={user}
            isSaving={mutation.isPending}
            onSave={(form) =>
              mutation.mutate({ id, ...form, email: form.email.trim() || undefined })
            }
          />
        )}
      </QueryState>
    </AdminFrame>
  );
}

function UserEditForm({
  user,
  isSaving,
  onSave,
}: {
  user: AdminUser;
  isSaving: boolean;
  onSave: (form: {
    name: string;
    email: string;
    role: "member" | "system_admin";
  }) => void;
}) {
  const [form, setForm] = useState<{
    name: string;
    email: string;
    role: "member" | "system_admin";
  }>({
    name: user.name ?? "",
    email: "",
    role:
      (user.system_admin ?? user.role === "system_admin") ? "system_admin" : "member",
  });

  return (
    <form
      className="form-stack admin-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(form);
      }}
    >
      <label className="field">
        <span>名前</span>
        <input
          value={form.name}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
        />
      </label>
      <label className="field">
        <span>新しいメールアドレス（変更する場合のみ）</span>
        <input
          type="email"
          value={form.email}
          onChange={(event) => setForm({ ...form, email: event.target.value })}
        />
      </label>
      <label className="field">
        <span>システム権限</span>
        <select
          value={form.role}
          onChange={(event) =>
            setForm({
              ...form,
              role: event.target.value === "system_admin" ? "system_admin" : "member",
            })
          }
        >
          <option value="member">一般ユーザー</option>
          <option value="system_admin">システム管理者</option>
        </select>
      </label>
      <Button type="submit" loading={isSaving}>
        保存
      </Button>
    </form>
  );
}
