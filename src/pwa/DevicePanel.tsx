import { Smartphone } from "lucide-react";

import { Button } from "../components/Button";
import { isAppleMobile, isInstalledApp, useInstallPrompt } from "./install";

/** 使っている端末だけに関わる設定。できることが無いブラウザでは出さない。 */
export function DevicePanel() {
  const install = useInstallPrompt();
  const installed = isInstalledApp();
  const manualInstall = !installed && isAppleMobile();
  if (!manualInstall && !install) return null;

  return (
    <section className="settings-panel" aria-labelledby="device-title">
      <div className="settings-panel-header">
        <Smartphone size={20} aria-hidden="true" />
        <div>
          <h2 id="device-title">この端末</h2>
          <p>
            {manualInstall
              ? "ブラウザの共有メニューから「ホーム画面に追加」を選ぶと、アプリとして使えます。追加した後、アプリでもう一度ログインしてください。"
              : "ブラウザのタブとは別の、アプリの画面で開けます。"}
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
    </section>
  );
}
