import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { driveKeys, fetchDriveItem, fetchDriveItems } from "../drive/api";
import { Button } from "../components/Button";
import { StatusBadge } from "../components/StatusBadge";
import type { AudioOrganizingOptions } from "./audioJobs";
import {
  audioCheckLabels,
  audioChecks,
  audioMode,
  audioModel,
  audioRunSummary,
  modeLabels,
  modelLabels,
  withAudioCheck,
  type AudioCheck,
  type AudioRunSettings,
  type BrowserCapability,
} from "./audioRunSettings";

export function AudioRunStatus({ settings }: { settings: AudioRunSettings }) {
  return (
    <div
      className="audio-run-status"
      role="group"
      aria-label="AI素材アップロードの実行内容"
    >
      {audioRunSummary(settings).map((label) => (
        <StatusBadge key={label}>{label}</StatusBadge>
      ))}
    </div>
  );
}

export function AudioRunSettingsPanel({
  organizationId,
  folderId,
  options,
  capability,
  settings,
  onChange,
}: {
  organizationId: number;
  folderId: number | null;
  options: AudioOrganizingOptions;
  capability: BrowserCapability;
  settings: AudioRunSettings;
  onChange: (settings: AudioRunSettings) => void;
}) {
  const [picking, setPicking] = useState<"folder" | "auto" | null>(null);
  const splitting = settings.output !== "rename";
  const checks = audioChecks(options, settings);
  const blocked = (Object.keys(checks) as AudioCheck[])
    .filter((check) => checks[check].byPolicy)
    .map((check) => audioCheckLabels[check]);
  const checkbox = (check: AudioCheck) => (
    <label className="checkbox-field" title={checks[check].reason}>
      <input
        type="checkbox"
        checked={checks[check].checked}
        disabled={checks[check].disabled}
        onChange={(event) => {
          const next = withAudioCheck(settings, check, event.target.checked);
          if (
            (next.output === "rename" && picking) ||
            (next.scope !== "full" && picking === "auto")
          )
            setPicking(null);
          onChange(next);
        }}
      />
      <span>
        {audioCheckLabels[check]}
        {checks[check].reason && (
          <span className="visually-hidden">（{checks[check].reason}）</span>
        )}
      </span>
    </label>
  );
  return (
    <div className="audio-run-settings" role="group" aria-label="AI素材整理の実行設定">
      <fieldset className="form-group">
        <legend>AI処理</legend>
        {checkbox("transcription")}
        {checkbox("organizing")}
      </fieldset>
      <hr />
      <fieldset className="form-group">
        <legend>ファイル操作</legend>
        {checkbox("split")}
        {checkbox("rename")}
        {splitting && (
          <label className="field">
            <span>生成先</span>
            <select
              value={picking ?? settings.destination}
              onChange={(event) => {
                const value = event.target.value;
                if (value === "current") {
                  setPicking(null);
                  onChange({ ...settings, destination: "current" });
                } else if (value === "folder" || value === "auto") {
                  setPicking(value);
                }
              }}
            >
              <option value="current">現在のフォルダ</option>
              <option value="folder">指定したフォルダ</option>
              {settings.scope === "full" && (
                <option value="auto">AIによる自動振り分け</option>
              )}
            </select>
          </label>
        )}
        {!splitting ? null : picking ? (
          <AudioDestinationPicker
            key={picking}
            organizationId={organizationId}
            initialId={settings.destination === picking ? settings.folderId : folderId}
            requireFolder={picking === "auto"}
            onCancel={() => setPicking(null)}
            onSelect={(folderId, folderName) => {
              onChange({ ...settings, destination: picking, folderId, folderName });
              setPicking(null);
            }}
          />
        ) : settings.destination !== "current" ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              setPicking(settings.destination === "auto" ? "auto" : "folder")
            }
          >
            {settings.folderName || "フォルダを選択"}
          </Button>
        ) : null}
      </fieldset>
      {settings.scope !== "split" && (
        <>
          <hr />
          <fieldset className="form-group">
            <legend>実行方式</legend>
            {settings.mode !== "server" && (
              <>
                <label className="field">
                  <span className="visually-hidden">実行方式</span>
                  <select
                    value={settings.mode ?? "standard"}
                    onChange={(event) => {
                      onChange({
                        ...settings,
                        mode: audioMode.parse(event.target.value),
                      });
                    }}
                  >
                    <option value="standard">{modeLabels.standard}</option>
                    <option value="fast" disabled={capability !== "available"}>
                      {modeLabels.fast}
                    </option>
                  </select>
                </label>
                {capability !== "available" && (
                  <small>
                    {capability === "checking"
                      ? "高速処理の対応状況を確認中です。"
                      : "この環境では高速処理を利用できません。"}
                  </small>
                )}
                <label className="field">
                  <span>文字起こしモデル</span>
                  <select
                    value={settings.model ?? "auto"}
                    onChange={(event) => {
                      onChange({
                        ...settings,
                        model: audioModel.parse(event.target.value),
                      });
                    }}
                  >
                    <option value="auto">{modelLabels.auto}</option>
                    <option value="small">{modelLabels.small}</option>
                    <option value="medium">{modelLabels.medium}</option>
                    {settings.mode === "fast" && (
                      <option value="large">{modelLabels.large}</option>
                    )}
                  </select>
                </label>
              </>
            )}
            {settings.mode === "server" && <span>{modeLabels.server}</span>}
          </fieldset>
        </>
      )}
      {blocked.length > 0 && (
        <small>{blocked.join("・")}は組織の設定で利用できません。</small>
      )}
    </div>
  );
}

function AudioDestinationPicker({
  organizationId,
  initialId,
  requireFolder,
  onCancel,
  onSelect,
}: {
  organizationId: number;
  initialId: number | null;
  requireFolder: boolean;
  onCancel: () => void;
  onSelect: (id: number | null, name: string) => void;
}) {
  const [folderId, setFolderId] = useState(initialId);
  const folder = useQuery({
    queryKey:
      folderId === null
        ? ["drive-items", organizationId, "audio-destination-root"]
        : driveKeys.detail(organizationId, folderId),
    queryFn: () =>
      folderId === null ? null : fetchDriveItem(organizationId, folderId),
    enabled: folderId !== null,
  });
  const children = useQuery({
    queryKey: driveKeys.list(organizationId, folderId),
    queryFn: () => fetchDriveItems(organizationId, folderId),
  });
  const folders =
    children.data?.filter(
      ({ item_type, deleted_at }) => item_type === "directory" && !deleted_at,
    ) ?? [];
  const name = folderId === null ? "共有ドライブ" : folder.data?.name;
  const title = requireFolder ? "振り分けの起点" : "生成先フォルダ";

  return (
    <div className="sidebar-audio-destination" role="group" aria-label={title}>
      <strong>
        {name ?? (folder.isError ? "フォルダを表示できません" : "フォルダを確認中")}
      </strong>
      {folderId !== null && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => setFolderId(folder.data?.parent_id ?? null)}
        >
          {folder.data ? "一つ上へ" : "共有ドライブへ"}
        </Button>
      )}
      {children.isError ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => void children.refetch()}
        >
          一覧の再読み込み
        </Button>
      ) : (
        <label className="field">
          <span>下の階層へ移動</span>
          <select
            value=""
            disabled={!folders.length}
            onChange={(event) => setFolderId(Number(event.target.value))}
          >
            <option value="">
              {children.isPending
                ? "読み込み中"
                : folders.length
                  ? "フォルダを開く"
                  : "下の階層なし"}
            </option>
            {folders.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button
        type="button"
        variant="secondary"
        disabled={
          !name ||
          (requireFolder && folderId === null) ||
          (folderId !== null && folder.data?.item_type !== "directory")
        }
        onClick={() => {
          if (name) onSelect(folderId, name);
        }}
      >
        このフォルダを選択
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel}>
        キャンセル
      </Button>
    </div>
  );
}
