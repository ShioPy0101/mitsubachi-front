import { useQuery } from "@tanstack/react-query";
import { useContext, useState } from "react";
import { Link, Navigate } from "react-router-dom";

import type { ApiError } from "../api/errors";
import type { OrganizationInvitation } from "../api/schemas";
import { BrandMark } from "../components/BrandMark";
import { ErrorState } from "../components/ErrorState";
import { LoadingIndicator } from "../components/LoadingIndicator";
import { fetchOrganizationInvitation } from "../organizationInvitations/api";
import { NewUsersOnlyPage } from "../organizationInvitations/NewUsersOnlyPage";
import { checkRegistrationInvitation } from "./api";
import { AuthContext } from "./AuthContext";
import { isUnusableInvitation, type AuthFormProps } from "./authForm";
import { AuthMethodForms } from "./AuthMethodForms";
import type { AuthMethod } from "./AuthMethodPicker";
import type { ReferralElement } from "./referral";
import { useDiscordAvailability } from "./useDiscord";
import { useInviteCode } from "./useInviteCode";

/** 招待リンクから開く、新規登録の画面。招待コードは画面に出さず、手で入力する画面（/sign-up）とも共有しない。 */
export function InviteSignUpPage() {
  const invite = useInviteCode();
  const status = useContext(AuthContext)?.status;

  if (!invite) return <ReopenLinkPage />;
  if (invite === "broken") return <UnusableInvitationPage reason="" />;
  if (status === "checking") return <LoadingIndicator label="招待を確認しています" />;
  // 別の招待リンクに替わったら、前の招待の入力やエラーを引き継がない。
  return (
    <InvitationGate
      key={invite.code}
      code={invite.code}
      referralRoute={invite.route}
      signedIn={status === "authenticated"}
    />
  );
}

// サーバーの説明は招待コードの入力を前提にしているので、招待リンクを開いた人に合わせて言い換える。
const refusalReasons: Record<string, string> = {
  invitation_consumed: "このリンクはすでに使用されています。",
  invitation_exhausted: "このリンクは利用可能回数の上限に達しました。",
  invitation_expired: "リンクの有効期限が切れています。",
  invitation_method_not_allowed: "選んだ方法では登録できません。",
};

/** 登録できない理由。見出し以上に伝えることが無ければ空文字。 */
const refusalReason = (error: ApiError) => refusalReasons[error.code ?? ""] ?? "";

/**
 * 組織に参加する（組織を作る）招待を、登録済みの人が承諾する画面。新規登録専用のリンクには無いので undefined。
 *
 * 招待コードの扱いは目的で分かれる。新規登録に使うコードは登録画面を離れたら捨てる。組織参加のコードは、ログインを挟んで
 * 確認画面へ戻るための行き先として、参加のフロー（OrganizationInvitationPage と LoginPage）に渡す。
 */
const confirmationPathOf = (code: string, { kind }: OrganizationInvitation) =>
  kind === "self_service_signup"
    ? undefined
    : `/organization-invitations/${encodeURIComponent(code)}`;

/** 招待を使えると確かめてから、登録フォームを出す。 */
function InvitationGate({
  code,
  referralRoute,
  signedIn,
}: {
  code: string;
  referralRoute?: ReferralElement[];
  signedIn: boolean;
}) {
  const invitation = useQuery({
    queryKey: ["invite-sign-up", code, signedIn],
    queryFn: async ({ signal }) => {
      const found = await fetchOrganizationInvitation(code, { signal });
      // 登録済みの人は新規登録できるかを問わない。使えるかどうかは、移った先の確認画面が示す。
      if (signedIn) return { found, unusable: null };
      try {
        await checkRegistrationInvitation(code, signal);
      } catch (error) {
        if (!isUnusableInvitation(error)) throw error;
        // 使い終えた招待でも、登録済みの本人はログインすれば作成済みの組織を開けるので、種類も返す。
        return { found, unusable: refusalReason(error) };
      }
      return { found, unusable: null };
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
    invitation.data?.unusable ??
    (isUnusableInvitation(invitation.error) ? refusalReason(invitation.error) : null);

  const confirmationPath =
    invitation.data && confirmationPathOf(code, invitation.data.found);

  if (unusable !== null)
    return <UnusableInvitationPage reason={unusable} returnTo={confirmationPath} />;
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
    return confirmationPath ? (
      <Navigate to={confirmationPath} replace />
    ) : (
      <NewUsersOnlyPage />
    );
  }

  return (
    <InviteSignUpForms
      code={code}
      referralRoute={referralRoute}
      invitation={invitation.data.found}
      onInvitationError={(error) => {
        if (!isUnusableInvitation(error)) return false;
        setRefusal(refusalReason(error));
        return true;
      }}
    />
  );
}

function InviteSignUpForms({
  code,
  referralRoute,
  invitation,
  onInvitationError,
}: {
  code: string;
  referralRoute?: ReferralElement[];
  invitation: OrganizationInvitation;
  onInvitationError: AuthFormProps["onInvitationError"];
}) {
  const discordAvailable = useDiscordAvailability();
  const selfService = invitation.kind === "self_service_signup";
  // 個別の招待では、Discord で登録できない。
  const registrationMethod = selfService
    ? (invitation.registration_method ?? "any")
    : "email";
  const accepted: AuthMethod[] =
    registrationMethod === "any" ? ["email", "discord"] : [registrationMethod];
  // 紹介リンクからは Discord だけで登録する。元の招待が Discord を認めていなくても、認めていることにはしない。
  const allowed = accepted.filter((method) => method === "discord" || !referralRoute);
  const methods = allowed.filter((method) => method === "email" || discordAvailable);

  if (allowed.includes("discord") && discordAvailable === undefined)
    return <LoadingIndicator label="招待を確認しています" />;
  if (allowed.length === 0) {
    return (
      <UnusableInvitationPage
        reason="このリンクからは新規登録できません。"
        returnTo={confirmationPathOf(code, invitation)}
      />
    );
  }

  return (
    <main className="auth-page">
      <section className="auth-panel" aria-labelledby="auth-title">
        <BrandMark />
        <h1 id="auth-title">新規登録</h1>
        {methods.length > 0 ? (
          <div className="form-stack">
            <AuthMethodForms
              mode="register"
              methods={methods}
              resolveInviteCode={() => code}
              referralRoute={referralRoute}
              onInvitationError={onInvitationError}
              sentNotice={
                selfService
                  ? // 登録済みのアドレスにはログイン用のメールが届く。どちらを送ったかは、サーバーも画面も区別して示さない。
                    "にメールを送信しました。届いたリンクを15分以内に開いてください。届かない場合や入力を間違えた場合は、メールアドレスを直して再送信できます。登録済みのメールアドレスには、ログイン用のリンクが届きます。"
                  : "に確認メールを送信しました。届かない場合や入力を間違えた場合は、メールアドレスを直して再送信できます。有効なのは、最後に送信したメールのリンクだけです。"
              }
            />
          </div>
        ) : (
          <p role="alert">
            現在、この招待リンクでは登録できません。しばらく待ってからもう一度お試しください。
          </p>
        )}
        <Link
          to="/sign-in"
          state={loginState(confirmationPathOf(code, invitation))}
          className="text-button"
        >
          アカウントをお持ちの方はログイン
        </Link>
        <Link to="/privacy" className="muted-link">
          プライバシーポリシー
        </Link>
      </section>
    </main>
  );
}

/** ログイン後に戻る画面を、LoginPage が受け取る形で渡す。 */
const loginState = (returnTo?: string) =>
  returnTo ? { from: { pathname: returnTo } } : undefined;

function UnusableInvitationPage({
  reason,
  returnTo,
}: {
  reason: string;
  returnTo?: string;
}) {
  return (
    <main className="state-page">
      <h1>この招待リンクは利用できません</h1>
      {reason ? <p role="alert">{reason}</p> : null}
      <p>招待リンクを受け取った相手に、新しいリンクを確認してください。</p>
      <Link to="/sign-in" state={loginState(returnTo)}>
        登録済みの方はログイン
      </Link>
    </main>
  );
}

function ReopenLinkPage() {
  return (
    <main className="state-page">
      <h1>招待リンクをもう一度開いてください</h1>
      <Link to="/sign-in">登録済みの方はログイン</Link>
    </main>
  );
}
