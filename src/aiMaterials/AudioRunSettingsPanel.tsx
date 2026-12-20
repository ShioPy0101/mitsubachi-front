import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { driveKeys, fetchDriveItem, fetchDriveItems } from "../drive/api";
import { Button } from "../components/Button";
import type { AudioOrganizingOptions } from "./audioJobs";
import {
  audioMode,
  audioModel,
  audioOutput,
  audioScope,
  audioScopes,
  modeLabels,
  modelLabels,
  type AudioRunSettings,
  type BrowserCapability,
} from "./audioRunSettings";

const outputLabels = {
  split: "分割・整理",
  rename: "元ファイル維持",
};

const scopeLabels = {
  split: "発話検出・素材分割のみ",
  transcription: "文字起こしまで",
  full: "構文補正・内容整理・命名まで",
};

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
  const scopes = audioScopes(options);
  const [picking, setPicking] = useState<"folder" | "auto" | null>(null);
  const renaming = settings.output === "rename";
  return (
    <div className="audio-run-settings" role="group" aria-label="AI素材整理の実行設定">
      {scopes.some((scope) => scope !== "split") && (
        <label className="field">
          <span>処理モード</span>
          <select
            value={renaming ? "rename" : "split"}
            onChange={(event) => {
              const output = audioOutput.parse(event.target.value);
              setPicking(null);
              onChange(
                output === "rename"
                  ? {
                      ...settings,
                      output,
                      scope:
                        settings.scope === "split"
                          ? scopes[scopes.length - 1]
                          : settings.scope,
                      destination: "current",
                    }
                  : { ...settings, output },
              );
            }}
          >
            <option value="split">{outputLabels.split}</option>
            <option value="rename">{outputLabels.rename}</option>
          </select>
        </label>
      )}
      {renaming && (
        <small>元のファイルを分割・移動せず、処理結果を元ファイルに紐付けます。</small>
      )}
      {scopes.length > 1 ? (
        <label className="field">
          <span>処理範囲</span>
          <select
            value={settings.scope}
            onChange={(event) => {
              const scope = audioScope.parse(event.target.value);
              if (picking === "auto" && scope !== "full") setPicking(null);
              onChange({ ...settings, scope });
            }}
          >
            {scopes.map((value) => (
              <option key={value} value={value}>
                {scopeLabels[value]}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <span>{scopeLabels.split}</span>
      )}
      {settings.scope !== "split" && settings.mode !== "server" && (
        <>
          <label className="field">
            <span>実行方式</span>
            <select
              value={settings.mode ?? "standard"}
              onChange={(event) => {
                onChange({ ...settings, mode: audioMode.parse(event.target.value) });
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
                onChange({ ...settings, model: audioModel.parse(event.target.value) });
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
      {settings.scope !== "split" && settings.mode === "server" && (
        <span>実行方式 {modeLabels.server}</span>
      )}
      {!renaming && (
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
      {renaming ? null : picking ? (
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
