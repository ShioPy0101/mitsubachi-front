import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link2, Unlink } from "lucide-react";
import { useState } from "react";

import type { CurrentUser } from "../api/schemas";
import { Button } from "../components/Button";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Modal } from "../components/Modal";
import { useToast } from "../components/ToastProvider";
import { authKeys } from "./api";
import { requestDiscordLink, unlinkDiscord } from "./discordApi";
import { needsReauthentication } from "./needsReauthentication";
import { ReauthenticationNotice } from "./ReauthenticationNotice";
import { useDiscordAvailability } from "./useDiscord";

/** ユーザー情報の画面で、Discord アカウントの連携を申し込む・解除する。連携は確認メールのリンクから進める。 */
export function DiscordAccountPanel({ user }: { user: CurrentUser }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const available = useDiscordAvailability();
  const [confirming, setConfirming] = useState(false);
  const link = useMutation({ mutationFn: requestDiscordLink });
  const unlink = useMutation({
    mutationFn: unlinkDiscord,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: authKeys.me });
      toast.show({ tone: "success", message: "Discordの連携を解除しました。" });
    },
    onSettled: () => setConfirming(false),
  });
  const username = user.discord_username;
  const error = link.error ?? unlink.error;

  // 使えない環境では、連携していない人に見せるものが無い。連携済みの人には、解除できるように出す。
  if (!username && !available) return null;

  return (
    <section className="settings-panel" aria-labelledby="discord-title">
      <div className="settings-panel-header">
        <Link2 size={20} aria-hidden="true" />
        <div>
          <h2 id="discord-title">Discord連携</h2>
          <p>
            {username
              ? "Discordでログインできます。"
              : "連携すると、メールに加えてDiscordでもログインできます。"}
          </p>
        </div>
      </div>

      {username ? (
        <dl className="settings-detail-list">
          <div>
            <dt>連携中のアカウント</dt>
            <dd>@{username}</dd>
          </div>
        </dl>
      ) : null}

      {needsReauthentication(error) ? (
        <ReauthenticationNotice action="Discordの連携を解除する" />
      ) : error ? (
        <p className="field-error" role="alert">
          {error.message}
        </p>
      ) : null}

      {username && !user.email ? (
        <p className="field-hint">
          ほかにログインする方法がないため、連携を解除できません。解除するには、先にメールアドレスを登録してください。
        </p>
      ) : null}

      <div className="settings-actions">
        {username ? (
          <Button
            type="button"
            variant="secondary"
            // 画面で押せなくするだけでなく、サーバーも最後のログイン手段の解除を断る。
            disabled={!user.email}
            onClick={() => setConfirming(true)}
          >
            <Unlink size={16} aria-hidden="true" />
            連携を解除
          </Button>
        ) : (
          <Button type="button" loading={link.isPending} onClick={() => link.mutate()}>
            連携する
          </Button>
        )}
      </div>

      <Modal
        open={link.isSuccess}
        title="確認メールを送信しました"
        onClose={() => link.reset()}
      >
        <p>
          登録済みのメールアドレスに送信されたリンクから、Discordアカウントの連携に進んでください。
        </p>
        <div className="modal-actions">
          <Button type="button" variant="secondary" onClick={() => link.reset()}>
            閉じる
          </Button>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirming}
        title="Discordの連携を解除"
        message="解除すると、Discordではログインできなくなります。登録済みのメールアドレスでは、これまでどおりログインできます。"
        confirmLabel="解除する"
        danger
        loading={unlink.isPending}
        onConfirm={() => unlink.mutate()}
        onClose={() => setConfirming(false)}
      />
    </section>
  );
}
