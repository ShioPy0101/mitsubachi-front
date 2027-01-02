import { useEffect, useRef, useState } from "react";

import { Button } from "../components/Button";
import { Modal } from "../components/Modal";
import { isSupportedAudioFile } from "../aiMaterials/audioJobs";
import { clearSharedFiles, useSharedFiles } from "../pwa/sharedFiles";
import { formatSize } from "./driveItemFormat";

/** ほかのアプリから共有されたファイルの扱いを選ぶ。選ぶまで、アップロードも AI の処理も始めない。AI の処理は、設定を確かめるまで始めない。 */
export function SharedFilesDialog({
  destination,
  organizing,
  onUpload,
  onOrganize,
}: {
  /** アップロードの保存先。 */
  destination: string;
  /** AI素材整理を始められる組織にだけ渡す。 */
  organizing?: {
    hint: string;
    maxSources: number;
    /**
     * 選んだ後に設定を確かめる画面が無い組織で渡す。以前に自分で選んだ設定でも、始める前にこのダイアログで確かめる。
     */
    confirm?: { summary: string; settings: React.ReactNode; blocked?: string };
  };
  onUpload: (files: File[]) => void;
  onOrganize: (files: File[]) => void;
}) {
  const files = useSharedFiles();
  // 確認中に別のファイルが共有されたら選び直せるよう、どのファイルの確認かを覚える。
  const [confirmingFiles, setConfirmingFiles] = useState<File[] | null>(null);
  const confirm = files && confirmingFiles === files ? organizing?.confirm : undefined;
  const confirming = !!confirm;
  const settingsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 押したボタンが消えるので、キーボードと読み上げの位置を設定の先頭へ移す。
    if (confirming) settingsRef.current?.focus();
  }, [confirming]);
  if (!files) return null;
  const choose = (action: (files: File[]) => void) => () => {
    clearSharedFiles();
    action(files);
  };
  const blocked = !organizing
    ? undefined
    : !files.every(isSupportedAudioFile)
      ? "AIで素材整理できるのは、MP3・WAV・FLACだけです。"
      : files.length > organizing.maxSources
        ? `AIで一度に素材整理できるのは、${organizing.maxSources}件までです。`
        : undefined;

  if (confirm)
    return (
      <Modal open title="AI素材整理の設定を確認" onClose={clearSharedFiles}>
        <div ref={settingsRef} tabIndex={-1} className="shared-files-settings">
          <p>{files.length}件の音声をアップロードし、この設定で処理します。</p>
          <p>保存先：{destination}</p>
          {/* 狭い画面では設定の一部がスクロールの外に出るので、全体を先に文章で示す。 */}
          <p>処理内容：{confirm.summary}</p>
          {confirm.settings}
        </div>
        {confirm.blocked && (
          <p id="shared-files-blocked" className="field-hint">
            {confirm.blocked}
          </p>
        )}
        <div className="modal-actions">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setConfirmingFiles(null)}
          >
            戻る
          </Button>
          <Button
            type="button"
            disabled={!!confirm.blocked}
            aria-describedby={confirm.blocked ? "shared-files-blocked" : undefined}
            onClick={choose(onOrganize)}
          >
            アップロードして開始
          </Button>
        </div>
      </Modal>
    );

  return (
    <Modal open title="共有されたファイル" onClose={clearSharedFiles}>
      {files.length === 0 ? (
        <p>
          ファイルを受け取れませんでした。共有元のアプリで、もう一度共有してください。
        </p>
      ) : (
        <>
          <ul className="shared-files" aria-label="ファイル">
            {files.map((file, index) => (
              <li key={index}>
                <span>{file.name}</span>
                <small>{formatSize(file.size)}</small>
              </li>
            ))}
          </ul>
          <p>保存先：{destination}</p>
          {organizing && (
            <p id="shared-files-hint" className="field-hint">
              {blocked ?? organizing.hint}
            </p>
          )}
        </>
      )}
      <div className="modal-actions">
        <Button type="button" variant="ghost" onClick={clearSharedFiles}>
          {files.length === 0 ? "閉じる" : "キャンセル"}
        </Button>
        {files.length > 0 && (
          <>
            {organizing && (
              <Button
                type="button"
                variant="secondary"
                disabled={!!blocked}
                aria-describedby="shared-files-hint"
                onClick={
                  organizing.confirm
                    ? () => setConfirmingFiles(files)
                    : choose(onOrganize)
                }
              >
                AIで素材整理
              </Button>
            )}
            <Button type="button" onClick={choose(onUpload)}>
              アップロード
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
