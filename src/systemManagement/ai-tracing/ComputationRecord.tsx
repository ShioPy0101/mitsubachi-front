import { ComputationBadge } from "./badges";
import type { Computation } from "./computation";
import { bytes, duration, number } from "./format";
import { computationNames, computationRuntimes, failureReasons } from "./labels";

const counts: Record<string, string> = {
  names: "調べた固有名詞",
  replaced: "置き換え",
  kept: "そのまま",
  undecided: "判断できず",
  patches: "書き換えた箇所",
  tags: "選んだタグ",
  placements: "選んだフォルダ",
  recordings: "調べた録音",
  hinted: "経路が分かった録音",
  lookups_failed: "検索に失敗した録音",
};

// 外部AIの呼び出しではないので、モデル・トークン数・HTTPステータスの欄は持たない。
export function ComputationRecord({ value }: { value: Computation }) {
  return (
    <div>
      <div>
        {computationNames[value.name] ?? value.name}{" "}
        <ComputationBadge value={value.outcome} />
      </div>
      <div className="board-muted">
        {[
          value.elapsed_ms != null && `処理時間 ${duration(value.elapsed_ms)}`,
          value.model_wait_ms != null &&
            `ほかに外部AIの回答待ち ${duration(value.model_wait_ms)}`,
          ...Object.entries(value.result ?? {})
            .filter(([key]) => counts[key])
            .map(([key, amount]) => `${counts[key]} ${number(Number(amount))}`),
          value.request_bytes != null && `入力 ${bytes(value.request_bytes)}`,
          value.runtime && (computationRuntimes[value.runtime] ?? value.runtime),
        ]
          .filter(Boolean)
          .join("・")}
      </div>
      {value.failures?.map((failure, index) => (
        <div key={index}>
          {index + 1}回目の失敗：{failureReasons[failure.code] ?? "理由"}{" "}
          <code>{failure.code}</code>
          {failure.message && <div className="board-muted">{failure.message}</div>}
        </div>
      ))}
      {!!value.failures?.length && value.outcome !== "failed" && (
        <div className="board-muted">{value.attempts}回目で完了しました</div>
      )}
    </div>
  );
}
