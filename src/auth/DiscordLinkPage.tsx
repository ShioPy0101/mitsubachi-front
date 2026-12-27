import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";

import { ApiError, ApiNetworkError } from "../api/errors";
import { BrandMark } from "../components/BrandMark";
import { checkDiscordLink, discordKeys, startDiscordLinking } from "./discordApi";
import { DiscordButton } from "./DiscordButton";
import { useDiscordRedirect } from "./useDiscord";
import { useSecretSearchParams } from "./useSecretSearchParams";

/**
 * 確認メールのリンクから開く、Discord 連携専用の画面。
 *
 * 開いただけでは、リンクが有効かどうかを確かめるだけで使用済みにしない。メールのリンクプレビューやセキュリティ
 * スキャナーが先に開くことがあるので、使用済みになるのはボタンを押したときに限る。
 */
export function DiscordLinkPage() {
  const params = useSecretSearchParams();
  // 値は URL から消えるので、最初に受け取ったものを使い続ける。
  const [token] = useState(() => params.get("token") ?? "");
  const account = useQuery({
    queryKey: discordKeys.link(token),
    queryFn: ({ signal }) => checkDiscordLink(token, signal),
    enabled: token !== "",
    retry: false,
    staleTime: Infinity,
    // key にトークンが入る。画面を離れた後もキャッシュに残さない。
    gcTime: 0,
  });
  const start = useDiscordRedirect(() => startDiscordLinking(token));
  // 通信できなかっただけなら、リンクは有効なことが多い。ボタンを残し、押し直せるようにする。
  const retryable = start.error instanceof ApiNetworkError;
  const error = token
    ? (account.error ?? (retryable ? null : start.error))
    : invalidLinkError;

  return (
    <main className="auth-page">
      <section
        className="auth-panel"
        aria-labelledby="discord-link-title"
        aria-busy={token !== "" && account.isPending}
      >
        <BrandMark />
        <h1 id="discord-link-title">Discordアカウントの連携</h1>
        {error ? (
          <>
            <p role="alert">{linkErrorMessage(error)}</p>
            {isSignedOut(error) ? null : (
              <Link to="/settings/user">ユーザー情報へ戻る</Link>
            )}
          </>
        ) : account.data ? (
          <>
            <p>みつばちのアカウントにDiscordアカウントを連携します。</p>
            <dl className="settings-detail-list">
              <div>
                <dt>連携先のアカウント</dt>
                <dd>{account.data.email}</dd>
              </div>
            </dl>
            <DiscordButton
              type="button"
              // 移動が始まるまで画面は残るので、成功した後も二重に押せないようにする。
              loading={start.isPending || start.isSuccess}
              onClick={() => start.mutate()}
            >
              Discordと連携する
            </DiscordButton>
            {retryable ? (
              <p className="field-error" role="alert">
                {start.error?.message}
              </p>
            ) : null}
          </>
        ) : (
          <p role="status">読み込んでいます</p>
        )}
      </section>
    </main>
  );
}

const invalidLinkError = new Error(
  "このリンクは無効です。設定画面から再度連携操作を行ってください。",
);

function isSignedOut(error: Error) {
  return error instanceof ApiError && error.status === 401;
}

/**
 * 連携を申し込んだブラウザとは別のブラウザで開くと、リンクが有効でもログインしていないことがある。リンクは使用済みに
 * ならないので、「無効」とは伝えず、開き直す場所を案内する。
 */
function linkErrorMessage(error: Error) {
  return isSignedOut(error)
    ? "連携操作を行ったブラウザでリンクを開いてください。"
    : error.message;
}
