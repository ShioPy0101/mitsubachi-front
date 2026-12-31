import { useState, type ReactNode } from "react";
import { OptionCard } from "../aiMaterials/OptionCard";
import { formatAudioTime } from "../aiMaterials/audioWaveform";
import { Button } from "../components/Button";
import { Modal } from "../components/Modal";
import {
  downloadPaddingValid,
  type ChannelOutput,
  type ChannelUse,
  type DownloadPadding,
  type DownloadProcessing,
} from "./audioDownload";
import { ChannelOutputFigure, ChannelUseFigure } from "./ChannelFigure";
import { DownloadRangeFigure } from "./DownloadRangeFigure";

// source：元の音声、all：すべての素材、selected：チェックした素材、sentence：1つの文章。
export type DownloadRange = "source" | "all" | "selected" | "sentence";
// 件数と、余白を含めた合計時間（ミリ秒。余白が正しくないときは undefined）。
export type DownloadMaterials = { count: number; totalMs?: number };

type DialogProps = {
  // 1つの文章だけをダウンロードするとき。範囲の選択の代わりに、この文章を示す。
  sentence?: { start_ms: number; end_ms: number; text: string };
  // 分からないときは undefined。
  sourceDurationMs?: number;
  // 元音声の加工は、解析時と同じファイルであることを確認できる場合に限る。
  sourceVerified: boolean;
  all: DownloadMaterials;
  selected: DownloadMaterials;
  padding: DownloadPadding;
  onPaddingChange: (padding: DownloadPadding) => void;
  // プレビューの「音量を自動調整」。初期値にだけ使い、ここで変えてもプレビューには影響しない。
  autoVolume: boolean;
  // 音量を決める最大振幅が分かっているか。
  volumeReady: boolean;
  // 元の音声のチャンネル数。分からないときは undefined。
  channelCount?: number;
  exporting: boolean;
  error: string;
  onClose: () => void;
  onDownload: (range: DownloadRange, processing: DownloadProcessing) => void;
};

// 「ダウンロード」を押したときに開く設定。素材の個別の選択は、開く前のプレビューで行う。
export function AudioDownloadDialog({
  open,
  ...props
}: DialogProps & { open: boolean }) {
  return (
    <Modal
      open={open}
      title="ダウンロード"
      className="audio-download-modal"
      onClose={props.onClose}
    >
      {/* 開くたびに作り直し、そのときのチェックの有無から初期の範囲を選び直す。 */}
      {open && <DownloadForm {...props} />}
    </Modal>
  );
}

// 狭いカードでは <wbr> の位置だけで折り返し、語の途中や括弧の前後で分かれないようにする。
const outputs: { value: ChannelOutput; label: ReactNode }[] = [
  {
    value: "source",
    label: (
      <>
        元のチャンネル
        <wbr />
        構成を維持
      </>
    ),
  },
  { value: "mono", label: "モノラル" },
  { value: "stereo", label: "ステレオ" },
];
const uses: { value: ChannelUse; label: ReactNode }[] = [
  { value: "both", label: "左右両方" },
  {
    value: "left",
    label: (
      <>
        左チャンネル
        <wbr />
        （L）
      </>
    ),
  },
  {
    value: "right",
    label: (
      <>
        右チャンネル
        <wbr />
        （R）
      </>
    ),
  },
];

const allChannels = (
  <>
    すべての
    <wbr />
    チャンネル
  </>
);

function materialsLabel({ count, totalMs }: DownloadMaterials) {
  if (count === 0) return "0件";
  return `${count}件・${totalMs === undefined ? "—" : formatAudioTime(totalMs, 1)}`;
}

function DownloadForm({
  sentence,
  sourceDurationMs,
  sourceVerified,
  all,
  selected,
  padding,
  onPaddingChange,
  autoVolume: initialAutoVolume,
  volumeReady,
  channelCount,
  exporting,
  error,
  onClose,
  onDownload,
}: DialogProps) {
  const [picked, setPicked] = useState<DownloadRange>();
  const [autoVolume, setAutoVolume] = useState(initialAutoVolume);
  const [output, setOutput] = useState<ChannelOutput>("source");
  const [use, setUse] = useState<ChannelUse>("both");
  const mono = channelCount === 1;
  const surround = channelCount !== undefined && channelCount > 2;
  // 素材が1つも無い（元音声の確認情報が無いなど）ときは、選べるのは元の音声だけ。
  const range = sentence
    ? "sentence"
    : (picked ?? (selected.count > 0 ? "selected" : all.count > 0 ? "all" : "source"));
  const ready = range === "source" || downloadPaddingValid(padding);
  const options = [
    {
      value: "source" as const,
      name: "元の音声",
      description: "無音区間も含めた音声全体",
      amount: sourceDurationMs ? formatAudioTime(sourceDurationMs, 1) : undefined,
      disabled: false,
    },
    {
      value: "all" as const,
      name: "すべての素材",
      description: "全素材を1つに結合",
      amount: materialsLabel(all),
      disabled: all.count === 0,
    },
    {
      value: "selected" as const,
      name: "選択した素材",
      description: "チェックした素材を結合",
      amount: materialsLabel(selected),
      disabled: selected.count === 0,
    },
  ];

  return (
    <form
      className="form-stack audio-download-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready)
          onDownload(range, {
            autoVolume: autoVolume && volumeReady && sourceVerified,
            output: sourceVerified ? output : "source",
            // 元の構成のままと、左右の無いモノラルの音声では、使う側を選ばせない。
            use: !sourceVerified || output === "source" || mono ? "both" : use,
          });
      }}
    >
      {sentence ? (
        <p className="audio-download-sentence">
          <span className="audio-transcript-time">
            {formatAudioTime(sentence.start_ms, 1)} –{" "}
            {formatAudioTime(sentence.end_ms, 1)}
          </span>
          <span>{sentence.text}</span>
        </p>
      ) : (
        <fieldset className="audio-download-ranges">
          <legend className="visually-hidden">ダウンロードする範囲</legend>
          {options.map(({ value, name, description, amount, disabled }) => (
            <label key={value} className="audio-download-range">
              <input
                type="radio"
                name="audio-download-range"
                checked={range === value}
                disabled={disabled}
                onChange={() => setPicked(value)}
              />
              <span className="audio-download-range-text">
                <strong>{name}</strong>
                <span>{description}</span>
                {amount && (
                  <span className="audio-download-range-amount">{amount}</span>
                )}
              </span>
              <DownloadRangeFigure range={value} />
            </label>
          ))}
        </fieldset>
      )}
      {range !== "source" && (
        <div className="audio-download-padding">
          <label className="field">
            前の余白（秒）
            <input
              type="number"
              min={0}
              max={30}
              step={0.1}
              value={padding.before}
              onChange={(event) =>
                onPaddingChange({
                  ...padding,
                  before: event.currentTarget.valueAsNumber,
                })
              }
            />
          </label>
          <label className="field">
            後の余白（秒）
            <input
              type="number"
              min={0}
              max={30}
              step={0.1}
              value={padding.after}
              onChange={(event) =>
                onPaddingChange({
                  ...padding,
                  after: event.currentTarget.valueAsNumber,
                })
              }
            />
          </label>
          <p className="field-hint">0〜30 秒の範囲で指定します。</p>
        </div>
      )}
      <label className="audio-file-preview-switch">
        <input
          type="checkbox"
          role="switch"
          checked={sourceVerified && autoVolume}
          disabled={!sourceVerified || !volumeReady}
          onChange={(event) => setAutoVolume(event.currentTarget.checked)}
        />
        音量を自動調整する
      </label>
      <fieldset className="audio-download-channels">
        <legend>出力形式</legend>
        <div className="option-choices">
          {outputs.map(({ value, label }) => (
            <OptionCard
              key={value}
              type="radio"
              name="audio-download-output"
              label={label}
              figure={
                <ChannelOutputFigure
                  output={value}
                  use={mono ? "both" : use}
                  channelCount={channelCount}
                />
              }
              checked={(sourceVerified ? output : "source") === value}
              disabled={!sourceVerified}
              onChange={() => setOutput(value)}
            />
          ))}
        </div>
      </fieldset>
      {!mono && (
        <fieldset className="audio-download-channels">
          <legend>使用するチャンネル</legend>
          <div className="option-choices">
            {uses.map(({ value, label }) => (
              <OptionCard
                key={value}
                type="radio"
                name="audio-download-use"
                // 3チャンネル以上では、左右のほかのチャンネルも合成する。
                label={surround && value === "both" ? allChannels : label}
                figure={<ChannelUseFigure use={value} channelCount={channelCount} />}
                checked={use === value}
                disabled={!sourceVerified || output === "source"}
                onChange={() => setUse(value)}
              />
            ))}
          </div>
        </fieldset>
      )}
      {!sourceVerified && (
        <p className="field-hint">元音声の確認情報がないため、加工できません。</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="modal-actions">
        <Button type="button" variant="ghost" onClick={onClose}>
          キャンセル
        </Button>
        <Button type="submit" loading={exporting} disabled={!ready}>
          ダウンロード
        </Button>
      </div>
    </form>
  );
}
