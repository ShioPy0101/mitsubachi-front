import { Button } from "../components/Button";
import type { AudioOrganizingOptions } from "./audioJobs";
import {
  audioMode,
  audioModel,
  audioScope,
  audioScopes,
  modeLabels,
  modelLabels,
  type AudioRunSettings,
  type BrowserCapability,
} from "./audioRunSettings";

const scopeLabels = {
  split: "発話検出・素材分割のみ",
  transcription: "文字起こしまで",
  full: "文章補正・自動命名・全体補正まで",
};

export function AudioRunSettingsPanel({
  options,
  capability,
  settings,
  onChange,
  onChooseFolder,
  onClose,
}: {
  options: AudioOrganizingOptions;
  capability: BrowserCapability;
  settings: AudioRunSettings;
  onChange: (settings: AudioRunSettings) => void;
  onChooseFolder: (destination: "folder" | "auto") => void;
  onClose: () => void;
}) {
  const scopes = audioScopes(options);
  return (
    <div
      className="audio-run-settings"
      role="group"
      aria-label="AI素材整理の実行設定"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      {scopes.length > 1 ? (
        <label className="field">
          <span>処理範囲</span>
          <select
            value={settings.scope}
            onChange={(event) => {
              onChange({ ...settings, scope: audioScope.parse(event.target.value) });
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
        <span>{modeLabels.server}</span>
      )}
      <label className="field">
        <span>生成先</span>
        <select
          value={settings.destination}
          onChange={(event) => {
            const value = event.target.value;
            if (value === "current") onChange({ ...settings, destination: "current" });
            else if (value === "folder" || value === "auto") onChooseFolder(value);
          }}
        >
          <option value="current">現在のフォルダ</option>
          <option value="folder">指定したフォルダ</option>
          {settings.scope === "full" && (
            <option value="auto">AIによる自動振り分け</option>
          )}
        </select>
      </label>
      {settings.destination !== "current" && (
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            onChooseFolder(settings.destination === "auto" ? "auto" : "folder")
          }
        >
          {settings.folderName || "フォルダを選択"}
        </Button>
      )}
      <Button type="button" variant="ghost" onClick={onClose}>
        閉じる
      </Button>
    </div>
  );
}
