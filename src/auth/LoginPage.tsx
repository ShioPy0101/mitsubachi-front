import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { useContext, useEffect, useState } from "react";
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
import { AuthMethodPicker, type AuthMethod } from "./AuthMethodPicker";
import { startDiscordAuthentication } from "./discordApi";
import { DiscordButton } from "./DiscordButton";
import { useDiscordRedirect, useDiscordAvailability } from "./useDiscord";

export const AUTH_RETURN_PATH_KEY = "mitsubachi.auth.returnPath";
const USER_SETTINGS_PATH = "/settings/user";
// 選んでいる方法のフォーム。共通の招待コード欄で Enter を押したときも、このフォームを送る。
const METHOD_FORM_ID = "auth-method-form";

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
  // 個別の招待は、アカウントを持つ人も同じ URL から始める。確認画面へ案内するために種類を調べる。
  // 調べられなくても、登録はこれまでどおりできる。
  const auth = useContext(AuthContext);
  const invitation = useQuery({
    queryKey: organizationInvitationKeys.detail(urlInvite ?? ""),
    queryFn: ({ signal }) => fetchOrganizationInvitation(urlInvite ?? "", { signal }),
    enabled: !!urlInvite,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const selfService = invitation.data?.kind === "self_service_signup";
  // 参加も組織の作成も、ログインしてから確認画面で承諾できる。メールアドレスの無い Discord の利用者は、この方法で参加する。
  const acceptable = invitation.data !== undefined && !selfService;
  const confirmationPath = `/organization-invitations/${encodeURIComponent(urlInvite ?? "")}`;
  const toast = useToast();
  const form = useForm<AuthFormValues>({
    resolver: zodResolver(authSchema),
    defaultValues: { email: "", displayName: "", inviteCode: "" },
  });
  const discordAvailable = useDiscordAvailability();
  const allowedMethods = allowedMethodsFor({
    mode,
    urlInvite,
    registrationMethod: selfService
      ? (invitation.data?.registration_method ?? "any")
      : null,
  });
  const methods = allowedMethods.filter(
    (candidate) => candidate === "email" || discordAvailable,
  );
  // 選べる方式が決まる前に入力欄を出すと、Discord だけの招待でもメールアドレスを求めてしまう。
  const resolvingMethods =
    mode === "register" &&
    ((!!urlInvite && invitation.isPending) ||
      (allowedMethods.includes("discord") && discordAvailable === undefined));
  const [pickedMethod, setPickedMethod] = useState<AuthMethod | null>(null);
  const method = resolvingMethods
    ? null
    : methods.length === 1
      ? methods[0]
      : pickedMethod && methods.includes(pickedMethod)
        ? pickedMethod
        : // 登録では先に選んでもらう。ログインでは、これまでどおりすぐ入力できるようにする。
          mode === "login"
          ? "email"
          : null;
  // 招待コードの問題なら、共通の入力欄に理由を示す。
  const showInvitationError = (error: unknown) => {
    const invitationProblem =
      mode === "register" &&
      error instanceof ApiError &&
      (error.code?.startsWith("invitation_") || error.code === "invalid_invitation");
    if (invitationProblem) form.setError("inviteCode", { message: error.message });
    return invitationProblem;
  };
  const startDiscord = useDiscordRedirect(startDiscordAuthentication, {
    onError: showInvitationError,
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
      if (showInvitationError(error)) return;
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

  // 使う招待コードを決める。ログインでは undefined、登録で使えるコードが無ければ null。
  const resolveInviteCode = () => {
    if (mode === "login") return undefined;
    if (urlInvite !== null) return inviteCheck.data ? urlInvite : null;
    const inviteCode = form.getValues("inviteCode")?.trim();
    if (inviteCode) return inviteCode;
    form.setError("inviteCode", { message: "招待コードを入力してください。" });
    return null;
  };

  useEffect(() => {
    if (!returnPath) return;
    localStorage.setItem(AUTH_RETURN_PATH_KEY, returnPath);
  }, [returnPath]);

  if (urlInvite && auth?.status === "authenticated") {
    if (selfService) return <NewUsersOnlyPage />;
    if (acceptable) return <Navigate to={confirmationPath} replace />;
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
        {returnPath ? (
          <p>
            {returnPath === USER_SETTINGS_PATH
              ? "ログイン後にユーザー情報の画面へ戻ります。"
              : "ログイン後に招待確認画面へ戻ります。"}
          </p>
        ) : null}
        {/* LP と同じ言葉で案内する。組織と管理者の仕組みは、登録する人には説明しない。 */}
        {selfService ? <p>登録すると、自分専用のドライブを利用できます。</p> : null}
        <div className="form-stack">
          {mode === "register" ? (
            <>
              <label className="field">
                <span>招待コード</span>
                {urlInvite === null ? (
                  <input
                    key="manual"
                    form={METHOD_FORM_ID}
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
          {resolvingMethods ? (
            <p role="status">登録方法を確認しています。</p>
          ) : methods.length === 0 ? (
            <p role="alert">
              現在、この招待リンクでは登録できません。しばらく待ってからもう一度お試しください。
            </p>
          ) : methods.length > 1 ? (
            <AuthMethodPicker
              legend={mode === "login" ? "ログイン方法" : "登録方法"}
              methods={methods}
              value={method}
              onChange={(next) => {
                form.clearErrors();
                startDiscord.reset();
                setPickedMethod(next);
              }}
            />
          ) : null}
          {/* 方法ごとにフォームを分ける。片方の入力や検証が、もう片方の送信に影響しないようにする。 */}
          {method === "email" ? (
            <form
              id={METHOD_FORM_ID}
              className="form-stack"
              noValidate
              onSubmit={(event) =>
                void form.handleSubmit((values) => {
                  const inviteCode = resolveInviteCode();
                  if (inviteCode === null) return;
                  mutation.mutate({ ...values, inviteCode });
                })(event)
              }
            >
              <p>入力したメールアドレスに確認メールを送信します。</p>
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
          ) : method === "discord" ? (
            <form
              id={METHOD_FORM_ID}
              className="form-stack"
              onSubmit={(event) => {
                event.preventDefault();
                form.clearErrors();
                const inviteCode = resolveInviteCode();
                if (inviteCode !== null) startDiscord.mutate(inviteCode);
              }}
            >
              <p>メールアドレスの入力は不要です。</p>
              <DiscordButton
                type="submit"
                // 移動が始まるまで画面は残るので、成功した後も二重に押せないようにする。
                loading={startDiscord.isPending || startDiscord.isSuccess}
                disabled={urlInvite !== null && !inviteCheck.data}
              >
                {mode === "login" ? "Discordでログイン" : "Discordで登録"}
              </DiscordButton>
              <small className="field-hint">
                利用するのは、DiscordのユーザーID・ユーザー名・表示名だけです。メールアドレスや参加しているサーバーの情報は取得しません。
              </small>
              {startDiscord.isError && !form.formState.errors.inviteCode ? (
                <p className="field-error" role="alert">
                  {startDiscord.error.message}
                </p>
              ) : null}
            </form>
          ) : null}
        </div>
        <Link
          to={mode === "login" ? "/sign-up" : "/sign-in"}
          state={
            acceptable ? { from: { pathname: confirmationPath } } : navigationState
          }
          className="text-button"
        >
          {mode === "login"
            ? "招待コードで登録する"
            : acceptable || selfService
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

/** この画面で許可する認証方式。サーバーに Discord の認証情報があるかは、ここでは考えない。 */
function allowedMethodsFor({
  mode,
  urlInvite,
  registrationMethod,
}: {
  mode: "login" | "register";
  urlInvite: string | null;
  registrationMethod: "any" | AuthMethod | null;
}): AuthMethod[] {
  // 手で入力するコードは種類が分からないので、どちらも選べるようにし、使えなければサーバーが断る。
  if (mode === "login" || urlInvite === null) return ["email", "discord"];
  // 個別の招待では、Discord で登録できない。
  if (registrationMethod === null) return ["email"];
  return registrationMethod === "any" ? ["email", "discord"] : [registrationMethod];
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
