import { useState } from "react";
import type { AudioOrganizingOptions } from "./audioJobs";
import { audioScopes, type AudioRunSettings } from "./audioRunSettings";
import { OptionCard } from "./OptionCard";
import {
  KeepFileFigure,
  RenameFigure,
  SplitFilesFigure,
  TranscribeFigure,
} from "./optionFigures";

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
  const named = settings.rename === true;
  const [notice, setNotice] = useState("");
  return (
    <div
      className="audio-run-settings"
      role="group"
      aria-label="AI素材アップロードの設定"
    >
      <fieldset className="form-group">
        <legend>保存形式</legend>
        <div className="option-choices">
          {(
            [
              [
                "rename",
                "元ファイルのまま保存する",
                "音声を分割せず、素材ごとの区間を記録します。",
                <KeepFileFigure named={named} />,
              ],
              [
                "split",
                "個別の素材ファイルに分割する",
                "素材ごとに独立した音声ファイルを作成します。",
                <SplitFilesFigure named={named} />,
              ],
            ] as const
          ).map(([value, label, description, figure]) => (
            <OptionCard
              key={value}
              type="radio"
              name="audio-output"
              label={label}
              description={description}
              figure={figure}
              checked={settings.output === value}
              onChange={() => {
                setNotice("");
                onChange({ ...settings, output: value });
              }}
            />
          ))}
        </div>
      </fieldset>
      <hr />
      <fieldset className="form-group">
        <legend>AI処理</legend>
        <div className="option-toggles">
          <OptionCard
            type="checkbox"
            label="素材の内容を解析する"
            figure={<TranscribeFigure />}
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
          <OptionCard
            type="checkbox"
            label="内容に合わせて名前を変更する"
            figure={<RenameFigure split={settings.output === "split"} />}
            checked={named}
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
        </div>
        {!canAnalyze && <small>素材解析は組織の設定で利用できません。</small>}
        {!canName && <small>名前の変更は組織の設定で利用できません。</small>}
        <small role="status">{notice}</small>
      </fieldset>
    </div>
  );
}
