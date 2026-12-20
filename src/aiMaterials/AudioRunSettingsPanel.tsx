import { useState } from "react";
import type { AudioOrganizingOptions } from "./audioJobs";
import {
  audioScopes,
  audioMode,
  audioModel,
  modeLabels,
  modelLabels,
  type AudioRunSettings,
  type BrowserCapability,
} from "./audioRunSettings";

export function AudioRunSettingsPanel({
  options,
  capability,
  settings,
  onChange,
}: {
  options: AudioOrganizingOptions;
  capability: BrowserCapability;
  settings: AudioRunSettings;
  onChange: (settings: AudioRunSettings) => void;
}) {
  const analysis = settings.scope !== "split";
  const scopes = audioScopes(options);
  const canAnalyze = options.transcription !== "none";
  const canName = canAnalyze && options.gemini;
  const splitting = settings.output === "split";
  const grouping = splitting && settings.groupSplitFiles === true;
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
        {splitting && (
          <label className="checkbox-field audio-group-split-files">
            <input
              type="checkbox"
              checked={grouping}
              onChange={(event) => {
                setNotice("");
                onChange({ ...settings, groupSplitFiles: event.target.checked });
              }}
            />
            新規フォルダにまとめる
          </label>
        )}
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
          {grouping
            ? "内容に合わせてファイル・フォルダ名を変更する"
            : "内容に合わせてファイル名を変更する"}
        </label>
        {!canName && <small>名前の変更は組織の設定で利用できません。</small>}
        <small role="status">{notice}</small>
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
