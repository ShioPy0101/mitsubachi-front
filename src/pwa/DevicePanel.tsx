import { useMutation, useQuery } from "@tanstack/react-query";
import { Smartphone } from "lucide-react";
import { useId } from "react";

import { useOfflineTranscriptsAllowed } from "../aiMaterials/audioPreferences";
import { errorMessage } from "../api/errors";
import { Button } from "../components/Button";
import { FieldError } from "../components/FieldError";
import {
  disableOfflineTranscripts,
  enableOfflineTranscripts,
  offlineTranscriptsEnabled,
  supportsOfflineTranscripts,
} from "../offline/offlineTranscripts";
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
  // 組織が禁止に変えた後も、有効にした人は無効にできるようにする。
  const offline =
    (useOfflineTranscriptsAllowed() || offlineTranscriptsEnabled(userId)) &&
    supportsOfflineTranscripts();
  if (!manualInstall && !install && !pushKey && !offline) return null;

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
      {pushKey ? (
        <DeviceSwitch
          label="AI素材整理の完了を通知する"
          hint="自分が始めた処理が終わると、この端末に届きます。素材や組織の名前は表示しません。"
          isEnabled={() => pushNotificationsEnabled(userId)}
          onChange={(enabled) =>
            enabled
              ? enablePushNotifications(userId, pushKey)
              : disablePushNotifications()
          }
        />
      ) : null}
      {offline ? (
        <DeviceSwitch
          label="閲覧した文字起こしを保存し、オフラインで読めるようにする"
          hint="対象は、保存を許可している組織の音声です。端末の空き容量に合わせて、閲覧したのが古いものから消します。無効にするか、ログアウトすると、すべて消えます。暗号化はしないので、画面ロックを設定した端末で使ってください。"
          isEnabled={() => offlineTranscriptsEnabled(userId)}
          onChange={async (enabled) => {
            if (enabled) enableOfflineTranscripts(userId);
            else await disableOfflineTranscripts();
          }}
        />
      ) : null}
    </section>
  );
}

function DeviceSwitch({
  label,
  hint,
  isEnabled,
  onChange,
}: {
  label: string;
  hint: string;
  // 端末に覚えた設定は、変えても再描画が起きないので、変更を終えるたびに読み直す。
  isEnabled: () => boolean;
  onChange: (enabled: boolean) => Promise<void>;
}) {
  const id = useId();
  const change = useMutation({ mutationFn: onChange });
  return (
    <div>
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={change.isPending ? change.variables : isEnabled()}
          disabled={change.isPending}
          aria-describedby={`${id}-hint ${id}-error`}
          onChange={(event) => change.mutate(event.currentTarget.checked)}
        />
        {label}
      </label>
      <p id={`${id}-hint`} className="field-hint">
        {hint}
      </p>
      <div id={`${id}-error`} role="alert">
        <FieldError error={change.error ? errorMessage(change.error) : undefined} />
      </div>
    </div>
  );
}
