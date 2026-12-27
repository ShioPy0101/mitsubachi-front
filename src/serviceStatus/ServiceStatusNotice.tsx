import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect } from "react";

import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import { checkService, hasNewVersion } from "./recovery";
import { setServiceStatus, useServiceStatus } from "./serviceStatus";

const messages = {
  update: "アップデート中です。しばらくお待ちください。",
  maintenance: "メンテナンス中です。しばらくお待ちください。",
  unreachable: "サーバーに接続できません。しばらくお待ちください。",
  updated: "アップデートが完了しました。",
};

/** 開いている全員の確認と復帰後の要求が、同じ瞬間に重ならないようにする。 */
const nextCheckDelay = () => 5_000 + Math.random() * 5_000;

/**
 * 停止を案内し、終わるのを待つ。
 * 入力中の内容を失わせないよう、画面は覆わず、自動では再読み込みもしない。
 */
export function ServiceStatusNotice() {
  const status = useServiceStatus();
  const queryClient = useQueryClient();
  const suspended = status !== "available" && status !== "updated";

  useEffect(() => {
    if (!suspended) return;
    let timer: number;
    let stopped = false;

    const schedule = () => {
      timer = window.setTimeout(() => void check(), nextCheckDelay());
    };
    const check = async () => {
      const next = await checkService();
      if (stopped) return;
      if (next !== "available") {
        setServiceStatus(next);
        schedule();
        return;
      }
      const updated = await hasNewVersion();
      if (stopped) return;
      setServiceStatus(updated ? "updated" : "available");
      // 表示できている画面は取り直さない。取り直すと、編集中のフォームが初期値に戻ることがある。
      void queryClient.refetchQueries({
        type: "active",
        predicate: (query) => query.state.status === "error",
      });
    };

    schedule();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [suspended, queryClient]);

  if (status === "available") return null;

  return (
    <div className="toast toast-info">
      <span>{messages[status]}</span>
      {status === "updated" ? (
        <>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            再読み込み
          </Button>
          <IconButton
            label="通知を閉じる"
            onClick={() => setServiceStatus("available")}
          >
            <X size={16} aria-hidden="true" />
          </IconButton>
        </>
      ) : null}
    </div>
  );
}
