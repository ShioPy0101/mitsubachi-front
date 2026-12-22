import { useState } from "react";
import type { AudioOrganizingOptions } from "./audioJobs";
import { audioScopes, type AudioRunSettings } from "./audioRunSettings";

export function AudioRunSettingsPanel({
  options,
  settings,
  onChange,
}: {
  options: AudioOrganizingOptions;
  settings: AudioRunSettings;
  onChange: (settings: AudioRunSettings) => void;
}) {
  const analysis = settings.scope !== "split";
  const scopes = audioScopes(options);
  const canAnalyze = options.transcription !== "none";
  const canName = canAnalyze && options.gemini;
  const [notice, setNotice] = useState("");
  return (
    <div
      className="audio-run-settings"
      role="group"
      aria-label="AI素材アップロードの設定"
    >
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
              checked={settings.output === value}
              onChange={() => {
                setNotice("");
                onChange({ ...settings, output: value });
              }}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <hr />
      <fieldset className="form-group">
        <legend>音声処理</legend>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={settings.normalizeVolume !== false}
            onChange={(event) =>
              onChange({ ...settings, normalizeVolume: event.target.checked })
            }
          />
          音量を自動調整する
        </label>
      </fieldset>
      <hr />
      <fieldset className="form-group">
        <legend>AI処理</legend>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={analysis}
            disabled={!canAnalyze}
            onChange={(event) => {
              const checked = event.target.checked;
              setNotice(
                !checked && settings.rename
                  ? "素材解析を無効にしたため、名前の変更も無効にしました。"
                  : "",
              );
              onChange({
                ...settings,
                scope: checked ? scopes[scopes.length - 1] : "split",
                rename: checked && settings.rename === true,
              });
            }}
          />
          素材の内容を解析する
        </label>
        {!canAnalyze && <small>素材解析は組織の設定で利用できません。</small>}
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={settings.rename === true}
            disabled={!canName}
            onChange={(event) => {
              const checked = event.target.checked;
              setNotice(
                checked && !analysis
                  ? "名前の変更に必要な素材解析を有効にしました。"
                  : "",
              );
              onChange({
                ...settings,
                scope: checked ? "full" : settings.scope,
                rename: checked,
              });
            }}
          />
          内容に合わせて名前を変更する
        </label>
        {!canName && <small>名前の変更は組織の設定で利用できません。</small>}
        <small role="status">{notice}</small>
      </fieldset>
    </div>
  );
}
