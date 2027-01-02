import { Button } from "../components/Button";
import { Modal } from "../components/Modal";
import { isSupportedAudioFile } from "../aiMaterials/audioJobs";
import { clearSharedFiles, useSharedFiles } from "../pwa/sharedFiles";
import { formatSize } from "./driveItemFormat";

/** ほかのアプリから共有されたファイルの扱いを選ぶ。選ぶまで、アップロードも AI の処理も始めない。 */
export function SharedFilesDialog({
  destination,
  organizing,
  onUpload,
  onOrganize,
}: {
  /** アップロードの保存先。 */
  destination: string;
  /** AI素材整理を始められる組織にだけ渡す。 */
  organizing?: { hint: string; maxSources: number };
  onUpload: (files: File[]) => void;
  onOrganize: (files: File[]) => void;
}) {
  const files = useSharedFiles();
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
                onClick={choose(onOrganize)}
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
