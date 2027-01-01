import { useEffect, useState } from "react";

import { canDecodeFlac, flacUnsupportedMessage } from "./flacSupport";

// 選んでから失敗する前に分かるよう、MP3 変換を強制する組織でだけ環境を確かめて知らせる。
export function FlacSupportNotice({ forced }: { forced: boolean }) {
  const [unsupported, setUnsupported] = useState(false);
  useEffect(() => {
    if (!forced) return;
    let active = true;
    void canDecodeFlac().then((supported) => {
      if (active) setUnsupported(!supported);
    });
    return () => {
      active = false;
    };
  }, [forced]);
  return forced && unsupported ? (
    <p className="notice-panel" role="status">
      {flacUnsupportedMessage}
    </p>
  ) : null;
}
