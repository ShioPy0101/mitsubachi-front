import { Link } from "react-router-dom";
import { DetailList } from "../components/AdminScaffold";
import type { AiJobDetail } from "./api";
import { StageBadge } from "./badges";
import { duration, number } from "./format";
import { stageReason } from "./labels";

const scopes: Record<string, string> = {
  split: "分割だけ（解析しない）",
  transcription: "文字起こしまで",
  full: "文字起こしと補正・命名まで",
};
const modes: Record<string, string> = {
  standard: "ブラウザ（標準）",
  fast: "ブラウザ（高速）",
  server: "サーバー",
};
const folderModes: Record<string, string> = {
  none: "フォルダを作らない",
  original: "元ファイル名のフォルダを作る",
  ai: "内容に合わせた名前のフォルダを作る",
  existing: "フォルダを作らない（既存のフォルダに振り分ける）",
};
const methods: Record<string, string> = {
  none: "行わない",
  browser: "利用者のブラウザ",
  cloud: "サーバー",
  whisper: "Whisper",
  gemini: "Gemini",
  gemini_transcribe: "Gemini",
};
const detections: Record<string, string> = {
  silence: "無音検出",
  browser_vad: "ブラウザでの発話検出",
};
const unrecorded = <span className="board-muted">未記録</span>;
const notOffered = <span className="board-muted">利用者は選べない項目</span>;

function enabled(value: boolean | null | undefined) {
  return value == null ? unrecorded : value ? "有効" : "無効";
}

function StageResult({ job, stage }: { job: AiJobDetail; stage: string }) {
  const found = job.stages.find(({ key }) => key === stage);
  if (!found) return unrecorded;
  return (
    <>
      <StageBadge value={found.status} />
      {found.reason && (
        <div className="board-muted">{stageReason(found.reason, found.blocked_by)}</div>
      )}
    </>
  );
}

type Row = {
  label: string;
  requested: React.ReactNode;
  system: React.ReactNode;
  result: React.ReactNode;
};

function rows(job: AiJobDetail): Row[] {
  const { requested, system, executed } = job.conditions;
  const settings = requested.settings;
  const given = (value: React.ReactNode) =>
    requested.source === "none"
      ? unrecorded
      : settings === null
        ? "指定なし（組織の設定のまま）"
        : value;
  const label = (labels: Record<string, string>, value: unknown) =>
    typeof value === "string" ? (labels[value] ?? value) : null;
  const policy = system.policy;
  const policyFlag = (key: string, fallback: boolean | null) =>
    typeof policy?.[key] === "boolean" ? enabled(policy[key]) : enabled(fallback);
  const scope = label(scopes, settings?.scope);
  // 範囲の指定が残っていない過去のジョブでは、補正まで行う設定だったかだけが分かる。
  const full = settings?.scope ? settings.scope === "full" : system.text_correction;
  const split = system.audio_split;
  const models = (values: string[]) => (values.length ? values.join("、") : null);
  return [
    {
      label: "処理の入口",
      requested:
        requested.processing_mode === "batch"
          ? "一括処理"
          : requested.processing_mode === "drive"
            ? "ドライブ"
            : unrecorded,
      system: "—",
      result: "—",
    },
    {
      label: "保存形式",
      requested: given(
        settings?.naming_only
          ? "元ファイルのまま保存する"
          : "個別の素材ファイルに分割する",
      ),
      system: "—",
      result: job.materials.naming_only
        ? `元ファイルのまま（${number(job.materials.total)}区間）`
        : `素材 ${number(job.materials.total)}件`,
    },
    {
      label: "フォルダの作成",
      requested: given(label(folderModes, settings?.folder_mode) ?? "指定なし"),
      system: "—",
      result: job.output_folder ? (
        <Link to={`/system-admin/drive-items/${job.output_folder.id}`}>
          {job.output_folder.name}
        </Link>
      ) : (
        "作成していない"
      ),
    },
    {
      label: "保存先の自動振り分け",
      requested: given(
        settings?.routing || settings?.folder_mode === "existing" ? "行う" : "行わない",
      ),
      system: "—",
      result: "—",
    },
    {
      label: "処理の範囲",
      requested: given(scope ?? unrecorded),
      system: system.recorded
        ? `文字起こし ${label(methods, system.transcription) ?? "—"}`
        : unrecorded,
      result: <StageResult job={job} stage="transcription" />,
    },
    {
      label: "文字起こしの方法・モデル",
      requested: given(
        settings?.mode
          ? `${label(modes, settings.mode)}・モデル ${settings.model === "auto" ? "自動" : (settings.model ?? "—")}`
          : "指定なし",
      ),
      system: system.transcription_provider
        ? (label(methods, system.transcription_provider) ?? "—")
        : system.recorded
          ? (label(methods, system.transcription) ?? "—")
          : unrecorded,
      result: models(executed.transcription_models) ?? "使用したモデルの記録なし",
    },
    {
      label: "内容に合わせた名前の変更",
      requested: given(
        settings?.keep_names
          ? "変更しない"
          : full
            ? "変更する"
            : full === false
              ? "処理の範囲に含まれない"
              : unrecorded,
      ),
      system: "—",
      result: <StageResult job={job} stage="naming" />,
    },
    {
      label: "文章補正",
      requested: given(
        full ? "行う" : full === false ? "処理の範囲に含まれない" : unrecorded,
      ),
      system: policyFlag("cloud_correction", system.text_correction),
      result: (
        <>
          <StageResult job={job} stage="text_correction" />
          <div className="board-muted">{models(executed.text_models)}</div>
        </>
      ),
    },
    {
      label: "固有名詞補正",
      requested: notOffered,
      system: policyFlag("proper_noun_correction", system.proper_noun_correction),
      result: (
        <>
          <StageResult job={job} stage="proper_nouns" />
          <div className="board-muted">{models(executed.decision_models)}</div>
        </>
      ),
    },
    {
      label: "自動タグ付け",
      requested: notOffered,
      system: policyFlag("auto_tagging", system.auto_tagging),
      result: <StageResult job={job} stage="tagging" />,
    },
    {
      label: "音声の前処理",
      requested: notOffered,
      system: split?.detection ? (
        <>
          {label(detections, split.detection)}
          <div className="board-muted">
            無音と見なす音量 {split.noise_db ?? "—"}dB・最短の無音{" "}
            {split.minimum_silence_ms ?? "—"}ms・前後の余白 {split.padding_ms ?? "—"}
            ms・{split.bitrate_kbps ?? "—"}kbps
          </div>
        </>
      ) : (
        unrecorded
      ),
      result: <StageResult job={job} stage="split" />,
    },
  ];
}

const sources = {
  recorded: "開始時の指定をそのまま保存した記録です。",
  job_snapshot:
    "開始時の指定を保存する前のジョブです。処理条件の写しに残っている指定だけを表示し、残っていない項目は「未記録」としています。",
  none: "開始時の指定は保存されていません。今の設定で補うことはしていません。",
};

// 開始時の条件。利用者の指定・当時の設定・実際の結果を並べ、行われなかった理由がどこにあるかを見分ける。
export function JobConditions({ job }: { job: AiJobDetail }) {
  const { requested, system } = job.conditions;
  const limits = system.split_limits;
  const limit = (key: string, format: (value: number) => string = number) =>
    typeof limits?.[key] === "number" ? format(limits[key]) : unrecorded;
  const batch = system.batch_request;
  const flag = (value: boolean | null | undefined, yes: string, no: string) =>
    value == null ? unrecorded : value ? yes : no;
  return (
    <section className="board-section" aria-labelledby="job-conditions">
      <div className="board-section-header">
        <h3 id="job-conditions">開始時の条件と結果</h3>
        <span className="board-muted">{sources[requested.source]}</span>
      </div>
      <div className="admin-table-scroll" role="region" aria-label="開始時の条件">
        <table className="admin-table ai-trace-table">
          <thead>
            <tr>
              <th scope="col">項目</th>
              <th scope="col">ユーザーの指定</th>
              <th scope="col">開始時の設定</th>
              <th scope="col">実際の結果</th>
            </tr>
          </thead>
          <tbody>
            {rows(job).map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td data-label="ユーザーの指定">{row.requested}</td>
                <td data-label="開始時の設定">{row.system}</td>
                <td data-label="実際の結果">{row.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>そのほかの設定</summary>
        <DetailList
          items={[
            {
              label: "AI利用ポリシー",
              value:
                typeof system.policy?.name === "string"
                  ? `${system.policy.name}（開始時点）`
                  : unrecorded,
            },
            {
              label: "指定した保存先フォルダ",
              value: requested.destination_id ? (
                <Link to={`/system-admin/drive-items/${requested.destination_id}`}>
                  #{requested.destination_id}
                </Link>
              ) : (
                "なし"
              ),
            },
            {
              label: "停止した状態で開始",
              value: flag(requested.start_paused, "はい", "いいえ"),
            },
            {
              label: "ブラウザの発話検出結果",
              value: flag(
                requested.browser_vad_supplied,
                "開始時に受け取った",
                "開始時には無い",
              ),
            },
            {
              label: "送信音声の再生速度",
              value: limit("audio_speed", (value) => `${value}倍`),
            },
            {
              label: "送信音声の無音の上限",
              value: limit("maximum_pause_ms", (value) => `${number(value)}ミリ秒`),
            },
            {
              label: "送信音声の圧縮",
              value:
                typeof limits?.compression_enabled === "boolean"
                  ? enabled(limits.compression_enabled)
                  : unrecorded,
            },
            {
              label: "圧縮のしきい値",
              value: limit("compression_threshold_db", (value) => `${value}dB`),
            },
            {
              label: "音声の長さの上限",
              value: limit("max_source_duration_ms", duration),
            },
            { label: "素材数の上限", value: limit("max_segments") },
            ...(batch
              ? [
                  {
                    label: "1リクエストの上限",
                    value: `${duration(batch.request_max_audio_ms as number)}・${batch.request_max_recordings}録音`,
                  },
                  {
                    label: "ほかの録音を待つ時間",
                    value: duration(batch.preparation_timeout_ms as number),
                  },
                ]
              : []),
          ]}
        />
      </details>
    </section>
  );
}
