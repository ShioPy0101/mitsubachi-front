import type { AiJobStage } from "./api";
import { StageBadge } from "./badges";
import { dateTime, number } from "./format";
import { stageNames, stageReason } from "./labels";

const counts: Record<string, string> = {
  segments: "素材",
  succeeded: "成功",
  failed: "失敗",
  assigned_words: "割り当てた語",
  unassigned_words: "割り当てられなかった語",
  decided: "判断した固有名詞",
  replaced: "置き換えた固有名詞",
  renamed_count: "名前を変えた数",
  source_name: "元ファイル",
  folder_name: "フォルダ",
  source_renamed: "元ファイルの名前",
  folder_renamed: "フォルダの名前",
  folder_moved: "フォルダの移動",
  tagged_count: "付けたタグ",
  rejected_tag_count: "使わなかったタグ",
  segment_count: "反映した素材",
  unanswered_materials: "応答に無かった素材",
  name_targets: "名前を付ける対象",
  names_proposed: "案があった対象",
  corrected_count: "文章を補正した素材",
};

const names: Record<string, string> = {
  renamed: "名前を変えた",
  same: "案が今の名前と同じ",
  no_title: "案なし",
};

function count(key: string, value: number | boolean | string) {
  const label = counts[key] ?? key;
  if (typeof value === "string") return `${label} ${names[value] ?? value}`;
  if (typeof value === "boolean") return `${label} ${value ? "変更あり" : "変更なし"}`;
  return `${label} ${number(value)}`;
}

export function StageTimeline({ stages }: { stages: AiJobStage[] }) {
  return (
    <ol className="ai-trace-stages">
      {stages.map((stage) => (
        <li key={stage.key} data-status={stage.status}>
          <div className="ai-trace-stage-title">
            <strong>{stageNames[stage.key] ?? stage.key}</strong>
            <StageBadge value={stage.status} />
          </div>
          <div className="board-muted">
            {[
              stage.reason && stageReason(stage.reason, stage.blocked_by),
              ...Object.entries(stage.counts ?? {}).map(([key, value]) =>
                count(key, value),
              ),
              stage.next_attempt_at && `次回 ${dateTime(stage.next_attempt_at)}`,
              stage.finished_at
                ? `${dateTime(stage.finished_at)} に終了`
                : stage.started_at && `${dateTime(stage.started_at)} から`,
            ]
              .filter(Boolean)
              .join("・")}
          </div>
        </li>
      ))}
    </ol>
  );
}
