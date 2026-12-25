import { useCallback, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";

// サイドバーで選んだファイルを、アップロードを受け持つ DrivePage に渡す。検証・競合の解決・進捗の表示を
// DrivePage に任せ、アップロード処理を二重に持たないため。File は履歴の state に残すと再読み込みで
// 送り直してしまうので、メモリーだけで受け渡す。
export type SidebarUpload = {
  organizationId: number;
  folderId: number | null;
  files: File[];
};

export type SidebarUploadContext = {
  sidebarUpload: SidebarUpload | null;
  // 受け取れるのは一度だけ。画面の再描画や effect の再実行で同じファイルを送り直さない。
  takeSidebarUpload: (upload: SidebarUpload) => boolean;
};

export function useSidebarUploadRequest() {
  const [sidebarUpload, setSidebarUpload] = useState<SidebarUpload | null>(null);
  const waiting = useRef<SidebarUpload | null>(null);
  const requestSidebarUpload = useCallback((upload: SidebarUpload) => {
    waiting.current = upload;
    setSidebarUpload(upload);
  }, []);
  const takeSidebarUpload = useCallback((upload: SidebarUpload) => {
    if (waiting.current !== upload) return false;
    waiting.current = null;
    setSidebarUpload(null);
    return true;
  }, []);
  return { sidebarUpload, requestSidebarUpload, takeSidebarUpload };
}

export function useSidebarUpload(): Partial<SidebarUploadContext> {
  return useOutletContext<SidebarUploadContext | null | undefined>() ?? {};
}

// ドライブを表示中なら今のフォルダ（直下は null）。ほかの画面では undefined。
export function currentDriveFolderId(pathname: string): number | null | undefined {
  const match = /^(?:\/organizations\/\d+)?\/drive(?:\/folder\/(\d+))?\/?$/.exec(
    pathname,
  );
  if (!match) return undefined;
  return match[1] ? Number(match[1]) : null;
}
