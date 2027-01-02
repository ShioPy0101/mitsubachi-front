import { useMutation, useQuery } from "@tanstack/react-query";
import { Smartphone } from "lucide-react";

import { errorMessage } from "../api/errors";
import { Button } from "../components/Button";
import { FieldError } from "../components/FieldError";
import { isAppleMobile, isInstalledApp, useInstallPrompt } from "./install";
import {
  disablePushNotifications,
  enablePushNotifications,
  fetchPushKey,
  pushNotificationsEnabled,
  supportsPushNotifications,
} from "./pushNotifications";

/** 使っている端末だけに関わる設定。できることが無いブラウザでは出さない。 */
export function DevicePanel({ userId }: { userId: number }) {
  const install = useInstallPrompt();
  const manualInstall = !isInstalledApp() && isAppleMobile();
  const { data: pushKey } = useQuery({
    queryKey: ["push-key"],
    queryFn: ({ signal }) => fetchPushKey(signal),
    enabled: supportsPushNotifications(),
  });
  if (!manualInstall && !install && !pushKey) return null;

  return (
    <section className="settings-panel" aria-labelledby="device-title">
      <div className="settings-panel-header">
        <Smartphone size={20} aria-hidden="true" />
        <div>
          <h2 id="device-title">この端末</h2>
          <p>
            {manualInstall
              ? "ブラウザの共有メニューから「ホーム画面に追加」を選ぶと、アプリとして使えます。追加した後、アプリでもう一度ログインしてください。"
              : install
                ? "ブラウザのタブとは別の、アプリの画面で開けます。"
                : "使っている端末だけに適用します。"}
          </p>
        </div>
      </div>
      {install ? (
        <div className="settings-actions">
          <Button type="button" variant="secondary" onClick={() => void install()}>
            アプリをインストール
          </Button>
        </div>
      ) : null}
      {pushKey ? <PushNotificationField userId={userId} publicKey={pushKey} /> : null}
    </section>
  );
}

function PushNotificationField({
  userId,
  publicKey,
}: {
  userId: number;
  publicKey: string;
}) {
  const change = useMutation({
    mutationFn: (enabled: boolean) =>
      enabled ? enablePushNotifications(userId, publicKey) : disablePushNotifications(),
  });
  const enabled = pushNotificationsEnabled(userId);
  return (
    <div>
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={change.isPending ? change.variables : enabled}
          disabled={change.isPending}
          aria-describedby="push-hint push-error"
          onChange={(event) => change.mutate(event.currentTarget.checked)}
        />
        AI素材整理の完了を通知する
      </label>
      <p id="push-hint" className="field-hint">
        自分が始めた処理が終わると、この端末に届きます。素材や組織の名前は表示しません。
      </p>
      <div id="push-error" role="alert">
        <FieldError error={change.error ? errorMessage(change.error) : undefined} />
      </div>
    </div>
  );
}
