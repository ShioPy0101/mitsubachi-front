import { StatusBadge } from "../components/StatusBadge";
import type { AudioOrganizingOptions } from "./audioJobs";
import {
  audioScopes,
  audioMode,
  audioModel,
  audioRunSummary,
  modeLabels,
  modelLabels,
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
  const analysis = settings.scope !== "split";
  const scopes = audioScopes(options);
  const canAnalyze = options.transcription !== "none";
  const canName = settings.scope === "full";
  const folderMode = settings.folderMode ?? "none";
  return (
    <div
      className="audio-run-settings"
      role="group"
      aria-label="AI素材アップロードの設定"
    >
      <fieldset className="form-group">
        <legend>素材解析</legend>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={analysis}
            disabled={!canAnalyze}
            onChange={(event) =>
              onChange({
                ...settings,
                scope: event.target.checked ? scopes[scopes.length - 1] : "split",
                rename: false,
                folderMode: folderMode === "ai" ? "original" : folderMode,
              })
            }
          />
          AIで素材の内容を解析する
        </label>
        <small>文字起こしと素材の区間情報を登録します。</small>
        {!canAnalyze && <small>組織の設定で利用できません。</small>}
      </fieldset>
      <hr />
      <fieldset className="form-group">
        <legend>保存形式</legend>
        {(
          [
            ["rename", "元ファイルのまま保存する"],
            ["split", "個別の素材ファイルに分割する"],
          ] as const
        ).map(([value, label]) => (
          <label className="checkbox-field" key={value}>
            <input
              type="radio"
              name="audio-output"
              checked={(settings.output ?? "split") === value}
              onChange={() => onChange({ ...settings, output: value })}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <hr />
      <fieldset className="form-group">
        <legend>ファイル名</legend>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={canName && settings.rename === true}
            disabled={!canName}
            onChange={(event) =>
              onChange({ ...settings, rename: event.target.checked })
            }
          />
          AIでファイル名を変更する
        </label>
        {!canName && (
          <small>
            {analysis ? "組織の設定で利用できません。" : "素材解析が必要です。"}
          </small>
        )}
      </fieldset>
      <hr />
      <fieldset className="form-group">
        <legend>フォルダ</legend>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={folderMode !== "none"}
            onChange={(event) =>
              onChange({
                ...settings,
                folderMode: event.target.checked ? "original" : "none",
              })
            }
          />
          新規フォルダにまとめる
        </label>
        {folderMode !== "none" && (
          <>
            <label className="checkbox-field">
              <input
                type="radio"
                name="audio-folder-name"
                checked={folderMode === "original"}
                onChange={() => onChange({ ...settings, folderMode: "original" })}
              />
              元ファイル名を使用する
            </label>
            <label className="checkbox-field">
              <input
                type="radio"
                name="audio-folder-name"
                checked={folderMode === "ai"}
                disabled={!canName}
                onChange={() => onChange({ ...settings, folderMode: "ai" })}
              />
              AIでフォルダ名を決める
            </label>
            {!canName && (
              <small>
                {analysis ? "組織の設定で利用できません。" : "素材解析が必要です。"}
              </small>
            )}
          </>
        )}
      </fieldset>
      {settings.scope !== "split" && (
        <details>
          <summary>詳細設定</summary>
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
        </details>
      )}
    </div>
  );
}
