import { useQuery } from "@tanstack/react-query";
import { useContext, useState } from "react";
import { Link, Navigate } from "react-router-dom";

import type { OrganizationInvitation } from "../api/schemas";
import { ErrorState } from "../components/ErrorState";
import { LoadingIndicator } from "../components/LoadingIndicator";
import { fetchOrganizationInvitation } from "../organizationInvitations/api";
import { NewUsersOnlyPage } from "../organizationInvitations/NewUsersOnlyPage";
import { checkRegistrationInvitation } from "./api";
import { AuthContext } from "./AuthContext";
import { isUnusableInvitation, type AuthFormProps } from "./authForm";
import { AuthMethodForms } from "./AuthMethodForms";
import type { AuthMethod } from "./AuthMethodPicker";
import { useDiscordAvailability } from "./useDiscord";
import { useInviteCode } from "./useInviteCode";

/** 招待リンクから開く、新規登録の画面。招待コードは画面に出さず、手で入力する画面（/sign-up）とも共有しない。 */
export function InviteSignUpPage() {
  const code = useInviteCode();
  const status = useContext(AuthContext)?.status;

  if (!code) return <ReopenLinkPage />;
  if (status === "checking") return <LoadingIndicator label="招待を確認しています" />;
  // 別の招待リンクに替わったら、前の招待の入力やエラーを引き継がない。
  return (
    <InvitationGate key={code} code={code} signedIn={status === "authenticated"} />
  );
}

/** 招待を使えると確かめてから、登録フォームを出す。 */
function InvitationGate({ code, signedIn }: { code: string; signedIn: boolean }) {
  const invitation = useQuery({
    queryKey: ["invite-sign-up", code, signedIn],
    queryFn: async ({ signal }) => {
      const found = await fetchOrganizationInvitation(code, { signal });
      // 登録済みの人は新規登録できるかを問わない。使えるかどうかは、移った先の確認画面が示す。
      if (!signedIn) await checkRegistrationInvitation(code, signal);
      return found;
    },
    // キーと応答に招待コードが入る。画面を離れたら、すぐにキャッシュから消す。
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  // 確認した後に使えなくなることもあるので、送信で断られた理由も同じ画面で示す。
  const [refusal, setRefusal] = useState<string | null>(null);
  const unusable =
    refusal ??
    (isUnusableInvitation(invitation.error) ? invitation.error.message : null);

  if (unusable) return <UnusableInvitationPage reason={unusable} />;
  if (invitation.isPending) return <LoadingIndicator label="招待を確認しています" />;
  // 通信の失敗などは招待の問題とは限らないので、やり直せるようにする。
  if (invitation.isError) {
    return (
      <main className="state-page">
        <ErrorState
          title="招待リンクを確認できませんでした"
          message={invitation.error.message}
          onRetry={() => void invitation.refetch()}
        />
      </main>
    );
  }
  if (signedIn) {
    return invitation.data.kind === "self_service_signup" ? (
      <NewUsersOnlyPage />
    ) : (
      <Navigate to={`/organization-invitations/${encodeURIComponent(code)}`} replace />
    );
  }

  return (
    <InviteSignUpForms
      code={code}
      invitation={invitation.data}
      onInvitationError={(error) => {
        if (!isUnusableInvitation(error)) return false;
        setRefusal(error.message);
        return true;
      }}
    />
  );
}

function InviteSignUpForms({
  code,
  invitation,
  onInvitationError,
}: {
  code: string;
  invitation: OrganizationInvitation;
  onInvitationError: AuthFormProps["onInvitationError"];
}) {
  const discordAvailable = useDiscordAvailability();
  const selfService = invitation.kind === "self_service_signup";
  // 個別の招待では、Discord で登録できない。
  const registrationMethod = selfService
    ? (invitation.registration_method ?? "any")
    : "email";
  const allowed: AuthMethod[] =
    registrationMethod === "any" ? ["email", "discord"] : [registrationMethod];
  const methods = allowed.filter((method) => method === "email" || discordAvailable);

  if (allowed.includes("discord") && discordAvailable === undefined)
    return <LoadingIndicator label="招待を確認しています" />;

  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="brand-mark" aria-hidden="true">
          M
        </div>
        <h1 id="auth-title">新規登録</h1>
        {/* LP と同じ言葉で案内する。組織と管理者の仕組みは、登録する人には説明しない。 */}
        {selfService ? <p>登録すると、自分専用のドライブを利用できます。</p> : null}
        {methods.length > 0 ? (
          <div className="form-stack">
            <AuthMethodForms
              mode="register"
              methods={methods}
              resolveInviteCode={() => code}
              onInvitationError={onInvitationError}
              discordDescription={
                registrationMethod === "discord"
                  ? "招待コードもメールアドレスも入力不要です。Discordアカウントだけで登録できます。"
                  : undefined
              }
              sentNotice={
                selfService
                  ? // 登録済みのアドレスにはログイン用のメールが届く。どちらを送ったかは、サーバーも画面も区別して示さない。
                    "にメールを送信しました。届いたリンクを15分以内に開いてください。届かない場合や入力を間違えた場合は、メールアドレスを直して再送信できます。登録済みのメールアドレスには、ログイン用のリンクが届きます。"
                  : "に確認メールを送信しました。届かない場合や入力を間違えた場合は、メールアドレスを直して再送信できます。招待リンクは、登録が完了するまで使用済みになりません。有効なのは、最後に送信したメールのリンクだけです。"
              }
            />
          </div>
        ) : (
          <p role="alert">
            現在、この招待リンクでは登録できません。しばらく待ってからもう一度お試しください。
          </p>
        )}
        {/* ログイン画面へ招待コードは渡さない。個別の招待は、ログインした後に開き直すと参加の確認へ進む。 */}
        {selfService ? null : (
          <p className="field-hint">
            アカウントをお持ちの方は、ログインした後に招待リンクをもう一度開いてください。
          </p>
        )}
        <Link to="/sign-in" className="text-button">
          アカウントをお持ちの方はログイン
        </Link>
        <Link to="/privacy" className="muted-link">
          プライバシーポリシー
        </Link>
      </section>
    </main>
  );
}

function UnusableInvitationPage({ reason }: { reason: string }) {
  return (
    <main className="state-page">
      <h1>この招待リンクは利用できません</h1>
      <p role="alert">{reason}</p>
      <p>招待リンクを受け取った相手に、新しいリンクを確認してください。</p>
      <Link to="/sign-in">登録済みの方はログイン</Link>
    </main>
  );
}

function ReopenLinkPage() {
  return (
    <main className="state-page">
      <h1>招待リンクをもう一度開いてください</h1>
      <p>
        ページを再読み込みしたり、ほかの画面へ移動したりすると、招待の情報は消えます。登録を続けるには、元の招待リンクを開き直してください。
      </p>
      <Link to="/sign-in">登録済みの方はログイン</Link>
    </main>
  );
}
