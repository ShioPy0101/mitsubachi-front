import { useContext, useEffect, useSyncExternalStore } from "react";

import { useAudioPreferences } from "../aiMaterials/audioPreferences";
import type { CurrentUser } from "../api/schemas";
import { AuthContext } from "../auth/AuthContext";
import { saveTranscript, syncTranscripts } from "./offlineTranscripts";

const SYNC_INTERVAL = 60 * 60 * 1000;

/** 画面を開いたとき、通信が戻ったとき、しばらく置いた画面に戻ったときに、保存済みの内容を確かめ直す。 */
export function useOfflineSync(user: CurrentUser | null) {
  useEffect(() => {
    if (!user) return;
    let syncedAt = 0;
    const sync = () => {
      syncedAt = Date.now();
      void syncTranscripts(user).catch(() => undefined);
    };
    const resume = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - syncedAt > SYNC_INTERVAL
      )
        sync();
    };
    sync();
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [user]);
}

/** 閲覧した音声の文字起こしを、利用者の設定と組織のポリシーが許すときだけ端末に残す。 */
export function useSaveViewedTranscript(organizationId: number | null, itemId: number) {
  const user = useContext(AuthContext)?.user;
  const allowed =
    useAudioPreferences(organizationId).data?.offline_transcripts === true;
  const userId = user?.id;
  const name = user?.memberships.find(
    ({ organization }) => organization.id === organizationId,
  )?.organization.name;
  useEffect(() => {
    if (!allowed || organizationId === null || !userId || name === undefined) return;
    void saveTranscript(userId, { id: organizationId, name }, itemId);
  }, [allowed, organizationId, userId, name, itemId]);
}

export function useOnline() {
  return useSyncExternalStore(subscribe, () => navigator.onLine);
}

function subscribe(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}
