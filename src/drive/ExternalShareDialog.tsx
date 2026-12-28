import { Copy, ExternalLink, RefreshCw } from "lucide-react";
import { useState } from "react";

import type { DriveItem } from "../api/schemas";
import { Button } from "../components/Button";
import { FormError } from "../components/FormError";
import type { ExternalShare } from "../externalShares/api";
import { displayName } from "./driveItemFormat";

export function ExternalShareDialog({
  items,
  createdShare,
  loading,
  submitError,
  regeneratingPassword,
  onRegeneratePassword,
  onSubmit,
}: {
  items: DriveItem[];
  createdShare: ExternalShare | null;
  loading: boolean;
  submitError?: string;
  regeneratingPassword: boolean;
  onRegeneratePassword: (id: number) => void;
  onSubmit: (input: {
    name: string;
    driveItemIds: number[];
    expiresAt: string | null;
    allowDownload: boolean;
    allowBulkDownload: boolean;
    passwordProtected: boolean;
    folderShareMode: "snapshot" | "dynamic";
  }) => void;
}) {
  const [name, setName] = useState("");
  const [expiresInDays, setExpiresInDays] = useState("7");
  const [allowDownload, setAllowDownload] = useState(true);
  const [allowBulkDownload, setAllowBulkDownload] = useState(true);
  const [passwordProtected, setPasswordProtected] = useState(false);
  const [followFolders, setFollowFolders] = useState(false);
  const hasFolder = items.some((item) => item.item_type === "directory");
  const effectiveName = name || defaultExternalShareName(items);

  if (createdShare?.share_url) {
    return (
      <div className="external-share-result">
        <input readOnly value={createdShare.share_url} aria-label="公開URL" />
        {createdShare.generated_password ? (
          <>
            <label className="field">
              <span>パスワード</span>
              <input
                readOnly
                value={createdShare.generated_password}
                aria-label="生成されたパスワード"
              />
            </label>
            <p className="external-share-once-note">
              このパスワードは再表示できません。安全な方法で共有してください。
            </p>
          </>
        ) : null}
        <FormError message={submitError} />
        <div className="modal-actions">
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              void navigator.clipboard?.writeText(createdShare.share_url ?? "")
            }
          >
            <Copy size={16} aria-hidden="true" />
            URLをコピー
          </Button>
          {createdShare.generated_password ? (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard?.writeText(
                    createdShare.generated_password ?? "",
                  )
                }
              >
                <Copy size={16} aria-hidden="true" />
                パスワードをコピー
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard?.writeText(
                    `公開URL: ${createdShare.share_url}\nパスワード: ${createdShare.generated_password}`,
                  )
                }
              >
                <Copy size={16} aria-hidden="true" />
                まとめてコピー
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            onClick={() =>
              window.open(createdShare.share_url, "_blank", "noopener,noreferrer")
            }
          >
            <ExternalLink size={16} aria-hidden="true" />
            リンクを開く
          </Button>
          {createdShare.password_required ? (
            <Button
              type="button"
              variant="secondary"
              loading={regeneratingPassword}
              onClick={() => onRegeneratePassword(createdShare.id)}
            >
              <RefreshCw size={16} aria-hidden="true" />
              パスワードを再発行
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <form
      className="form-stack external-share-form"
      onSubmit={(event) => {
        event.preventDefault();
        const expiresAt = expiresInDays
          ? new Date(
              Date.now() + Number(expiresInDays) * 24 * 60 * 60 * 1000,
            ).toISOString()
          : null;
        onSubmit({
          name: effectiveName.trim(),
          driveItemIds: items.map((item) => item.id),
          expiresAt,
          allowDownload,
          allowBulkDownload: allowDownload && allowBulkDownload,
          passwordProtected,
          folderShareMode: hasFolder && followFolders ? "dynamic" : "snapshot",
        });
      }}
    >
      <div className="external-share-targets">
        <span>公開対象</span>
        <ul>
          {items.slice(0, 6).map((item) => (
            <li key={item.id}>{displayName(item)}</li>
          ))}
        </ul>
        <strong>合計 {items.length}件</strong>
      </div>
      <label className="field">
        <span>公開名</span>
        <input
          value={effectiveName}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="field">
        <span>有効期限</span>
        <select
          value={expiresInDays}
          onChange={(event) => setExpiresInDays(event.target.value)}
        >
          <option value="1">1日間</option>
          <option value="7">7日間</option>
          <option value="30">30日間</option>
          <option value="">無期限</option>
        </select>
      </label>
      <fieldset className="check-stack">
        <legend>ダウンロード</legend>
        <label>
          <input
            type="checkbox"
            checked={allowDownload}
            onChange={(event) => setAllowDownload(event.target.checked)}
          />
          個別ダウンロードを許可
        </label>
        <label>
          <input
            type="checkbox"
            checked={allowBulkDownload}
            disabled={!allowDownload}
            onChange={(event) => setAllowBulkDownload(event.target.checked)}
          />
          一括ダウンロードを許可
        </label>
      </fieldset>
      <fieldset className="check-stack">
        <legend>パスワード保護</legend>
        <label>
          <input
            type="checkbox"
            checked={passwordProtected}
            onChange={(event) => setPasswordProtected(event.target.checked)}
          />
          パスワード保護を有効にする
        </label>
      </fieldset>
      {hasFolder ? (
        <fieldset className="check-stack">
          <legend>フォルダ内の今後の変更を共有に反映する</legend>
          <label>
            <input
              type="checkbox"
              checked={followFolders}
              onChange={(event) => setFollowFolders(event.target.checked)}
            />
            反映する
          </label>
          <p>
            {followFolders
              ? "今後追加されるファイルも公開対象になります。"
              : "共有作成時点のファイルだけを公開します。"}
          </p>
        </fieldset>
      ) : null}
      <FormError message={submitError} />
      <div className="modal-actions">
        <Button
          type="submit"
          loading={loading}
          disabled={!effectiveName.trim() || items.length === 0}
        >
          公開リンクを作成
        </Button>
      </div>
    </form>
  );
}

function defaultExternalShareName(items: DriveItem[]) {
  if (items.length === 1) return displayName(items[0]);
  return `${new Date().toLocaleDateString("ja-JP", { year: "numeric", month: "long" })} 共有データ`;
}
