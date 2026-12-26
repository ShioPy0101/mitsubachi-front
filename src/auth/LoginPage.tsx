import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { useContext, useEffect } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation } from "react-router-dom";
import { z } from "zod";

import { ApiError } from "../api/errors";
import { Button } from "../components/Button";
import { FieldError } from "../components/FieldError";
import { LoadingIndicator } from "../components/LoadingIndicator";
import { useToast } from "../components/ToastProvider";
import {
  fetchOrganizationInvitation,
  organizationInvitationKeys,
} from "../organizationInvitations/api";
import { NewUsersOnlyPage } from "../organizationInvitations/NewUsersOnlyPage";
import { AuthContext } from "./AuthContext";
import { checkRegistrationInvitation, login, registerByInvite } from "./api";
import { XTwitterButton } from "./XTwitterButton";

export const AUTH_RETURN_PATH_KEY = "mitsubachi.auth.returnPath";
const USER_SETTINGS_PATH = "/settings/user";

const authSchema = z.object({
  email: z.string().email("メールアドレスを入力してください。"),
  displayName: z.string().max(50, "表示名は50文字以内で入力してください。").optional(),
  inviteCode: z.string().optional(),
});

type AuthFormValues = {
  email: string;
  displayName?: string;
  inviteCode?: string;
};

export function LoginPage({ mode }: { mode: "login" | "register" }) {
  const location = useLocation();
  const navigationState: unknown = location.state;
  const urlInvite =
    mode === "register" ? new URLSearchParams(location.search).get("invite") : null;
  const inviteCheck = useQuery({
    queryKey: ["signup-invitation", location.key],
    queryFn: async ({ signal }) => {
      await checkRegistrationInvitation(urlInvite ?? "", signal);
      return true;
    },
    enabled: urlInvite !== null,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  // 組織作成の招待は、アカウントを持つ人も同じ URL から始める。確認画面へ案内するために種類を調べる。
  // 調べられなくても、登録はこれまでどおりできる。
  const auth = useContext(AuthContext);
  const invitation = useQuery({
    queryKey: organizationInvitationKeys.detail(urlInvite ?? ""),
    queryFn: ({ signal }) => fetchOrganizationInvitation(urlInvite ?? "", { signal }),
    enabled: !!urlInvite,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const createsTenant = invitation.data?.kind === "tenant_creation";
  const selfService = invitation.data?.kind === "self_service_signup";
  const confirmationPath = `/organization-invitations/${encodeURIComponent(urlInvite ?? "")}`;
  const toast = useToast();
  const form = useForm<AuthFormValues>({
    resolver: zodResolver(authSchema),
    defaultValues: { email: "", displayName: "", inviteCode: "" },
  });
  const mutation = useMutation({
    mutationFn: (values: AuthFormValues) =>
      mode === "login"
        ? login(values.email)
        : registerByInvite(
            values.email,
            values.inviteCode ?? "",
            values.displayName ?? "",
          ),
    onSuccess: () => {
      toast.show({
        tone: "success",
        message: "メールを送信しました。受信したリンクから続行してください。",
      });
    },
    onError: (error) => {
      if (
        mode === "register" &&
        error instanceof ApiError &&
        (error.code?.startsWith("invitation_") || error.code === "invalid_invitation")
      ) {
        form.setError("inviteCode", { message: error.message });
        return;
      }
      toast.show({
        tone: "danger",
        message: error instanceof Error ? error.message : "送信に失敗しました。",
      });
    },
  });
  // ログインでは、登録の有無を推測できないようサーバーが常に同じ応答を返すため、送信済みとは示さない。
  const sentEmail =
    mode === "register" && mutation.isSuccess ? mutation.variables.email : null;
  const returnPath = returnPathFrom(navigationState);

  useEffect(() => {
    if (!returnPath) return;
    localStorage.setItem(AUTH_RETURN_PATH_KEY, returnPath);
  }, [returnPath]);

  if (urlInvite && auth?.status === "authenticated") {
    if (selfService) return <NewUsersOnlyPage />;
    if (createsTenant) return <Navigate to={confirmationPath} replace />;
    if (invitation.isPending) return <LoadingIndicator label="招待を確認しています" />;
  }

  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="brand-mark" aria-hidden="true">
          M
        </div>
        <h1 id="auth-title">
          {mode === "login"
            ? "ログイン"
            : selfService
              ? "新規登録"
              : "招待コードで登録"}
        </h1>
        <p>
          {returnPath
            ? returnPath === USER_SETTINGS_PATH
              ? "ログイン後にユーザー情報の画面へ戻ります。"
              : "ログイン後に招待確認画面へ戻ります。"
            : selfService
              ? "入力したメールアドレスに確認メールを送信します。確認を終えると、あなたを管理者とする新しい組織が作成されます。"
              : "入力したメールアドレスに確認メールを送信します。"}
        </p>
        <form
          onSubmit={(event) => {
            void form.handleSubmit((values) => {
              if (urlInvite !== null && !inviteCheck.data) return;
              const inviteCode = urlInvite ?? values.inviteCode?.trim();
              if (mode === "register" && !inviteCode) {
                form.setError("inviteCode", {
                  message: "招待コードを入力してください。",
                });
                return;
              }
              mutation.mutate({ ...values, inviteCode });
            })(event);
          }}
          noValidate
          className="form-stack"
        >
          <label className="field">
            <span>メールアドレス</span>
            <input
              type="email"
              autoComplete="email"
              aria-invalid={Boolean(form.formState.errors.email)}
              {...form.register("email")}
            />
            <FieldError error={form.formState.errors.email?.message} />
          </label>
          {mode === "register" ? (
            <>
              <label className="field">
                <span>表示名</span>
                <input
                  type="text"
                  autoComplete="name"
                  aria-invalid={Boolean(form.formState.errors.displayName)}
                  {...form.register("displayName")}
                />
                <FieldError error={form.formState.errors.displayName?.message} />
              </label>
              <label className="field">
                <span>招待コード</span>
                {urlInvite === null ? (
                  <input
                    key="manual"
                    type="text"
                    autoComplete="one-time-code"
                    aria-invalid={Boolean(form.formState.errors.inviteCode)}
                    {...form.register("inviteCode")}
                  />
                ) : (
                  <input
                    key="invitation-url"
                    type="text"
                    value={urlInvite}
                    readOnly
                    aria-invalid={
                      inviteCheck.isError || Boolean(form.formState.errors.inviteCode)
                    }
                  />
                )}
                <FieldError
                  error={
                    typeof form.formState.errors.inviteCode?.message === "string"
                      ? form.formState.errors.inviteCode.message
                      : urlInvite !== null
                        ? inviteCheck.error?.message
                        : undefined
                  }
                />
              </label>
              {urlInvite !== null && inviteCheck.isPending && (
                <p role="status">招待コードを確認中です。</p>
              )}
              {urlInvite !== null && inviteCheck.isError && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void inviteCheck.refetch()}
                >
                  招待コードを再確認
                </Button>
              )}
            </>
          ) : null}
          <Button
            type="submit"
            loading={mutation.isPending}
            disabled={urlInvite !== null && !inviteCheck.data}
          >
            <Mail size={16} aria-hidden="true" />
            {sentEmail ? "メールを再送信" : "メールを送信"}
          </Button>
          {sentEmail && selfService ? (
            // 登録済みのアドレスにはログイン用のメールが届く。どちらを送ったかは、サーバーも画面も区別して示さない。
            <p role="status">
              {sentEmail}{" "}
              にメールを送信しました。届いたリンクを15分以内に開いてください。届かない場合や入力を間違えた場合は、
              メールアドレスを直して再送信できます。登録済みのメールアドレスには、ログイン用のリンクが届きます。
            </p>
          ) : sentEmail ? (
            <p role="status">
              {sentEmail}{" "}
              に確認メールを送信しました。届かない場合や入力を間違えた場合は、
              メールアドレスを直して再送信できます。招待コードは、登録が完了するまで使用済みになりません。
              有効なのは、最後に送信したメールのリンクだけです。
            </p>
          ) : null}
        </form>
        {/* X での新規登録は、公開のセルフサービス型の招待リンクだけで受け付ける。 */}
        {mode === "login" ? (
          <XTwitterButton />
        ) : selfService && urlInvite && inviteCheck.data ? (
          <XTwitterButton inviteCode={urlInvite} />
        ) : null}
        <Link
          to={mode === "login" ? "/sign-up" : "/sign-in"}
          state={
            createsTenant ? { from: { pathname: confirmationPath } } : navigationState
          }
          className="text-button"
        >
          {mode === "login"
            ? "招待コードで登録する"
            : createsTenant || selfService
              ? "アカウントをお持ちの方はログイン"
              : "ログインへ戻る"}
        </Link>
        <Link to="/drive" className="muted-link">
          ログイン済みの場合はドライブへ
        </Link>
        <Link to="/privacy" className="muted-link">
          プライバシーポリシー
        </Link>
      </section>
    </main>
  );
}

// 戻り先は決まった画面だけを受け付ける。
function returnPathFrom(state: unknown) {
  const from = (state as { from?: { pathname?: unknown } } | null)?.from;
  return typeof from?.pathname === "string" &&
    (from.pathname === USER_SETTINGS_PATH ||
      from.pathname.startsWith("/organization-invitations/"))
    ? from.pathname
    : null;
}
