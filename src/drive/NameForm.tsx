import type { DuplicateContentFile } from "../api/errors";
import { Button } from "../components/Button";
import { FormError } from "../components/FormError";
import { formatDate, formatSize } from "./driveItemFormat";

export function NameForm({
  value,
  submitLabel,
  loading,
  message,
  messageTone = "danger",
  submitError,
  duplicateFiles = [],
  onOpenDuplicateLocation,
  onChange,
  onSubmit,
}: {
  value: string;
  submitLabel: string;
  loading: boolean;
  message?: string;
  messageTone?: "info" | "warn" | "danger";
  submitError?: string;
  duplicateFiles?: DuplicateContentFile[];
  onOpenDuplicateLocation?: (parentId: number | null) => void;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
}) {
  const trimmed = value.trim();
  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed) onSubmit(trimmed);
      }}
    >
      {message ? (
        <p className={`form-message form-message-${messageTone}`}>{message}</p>
      ) : null}
      {duplicateFiles.length > 0 ? (
        <div className="duplicate-files" aria-label="同じ内容の既存ファイル">
          <ul>
            {duplicateFiles.map((file) => (
              <li key={file.id}>
                <div>
                  <strong>{file.name}</strong>
                  <span>
                    保存先: {file.deleted ? "ごみ箱" : (file.parent_name ?? "ドライブ")}
                  </span>
                  {file.owner_display_name ? (
                    <span>アップロード者: {file.owner_display_name}</span>
                  ) : null}
                  {file.created_at ? (
                    <span>作成日時: {formatDate(file.created_at)}</span>
                  ) : null}
                  <span>サイズ: {formatSize(file.file_size)}</span>
                </div>
                {!file.deleted && onOpenDuplicateLocation ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => onOpenDuplicateLocation(file.parent_id)}
                  >
                    保存先を開く
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <label className="field">
        <span>名前</span>
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoFocus
        />
      </label>
      <FormError message={submitError} />
      <div className="modal-actions">
        <Button type="submit" loading={loading} disabled={!trimmed}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
