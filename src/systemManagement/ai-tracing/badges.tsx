import {
  adoptions,
  computationOutcomes,
  outcomes,
  stageStatuses,
  verdicts,
} from "./labels";

type Tone = "success" | "danger" | "warning" | "active" | "plain";

export function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className="status-badge ai-trace-badge" data-tone={tone}>
      {children}
    </span>
  );
}

const tones: Record<string, Tone> = {
  completed: "success",
  succeeded: "success",
  answered: "success",
  saved: "success",
  failed: "danger",
  unusable: "danger",
  provider_error: "danger",
  rejected: "danger",
  no_answer: "danger",
  not_saved: "warning",
  partial: "warning",
  no_result: "warning",
  undetermined: "warning",
  partly_saved: "warning",
  interrupted: "warning",
  cancelled: "warning",
  stopped: "warning",
  preparing: "active",
  processing: "active",
  running: "active",
  waiting: "active",
  pending: "active",
};

function labelled(labels: Record<string, string>) {
  return function LabelledBadge({ value }: { value?: string | null }) {
    if (!value) return <span className="board-muted">未記録</span>;
    return <Badge tone={tones[value] ?? "plain"}>{labels[value] ?? value}</Badge>;
  };
}

export const OutcomeBadge = labelled(outcomes);
export const StageBadge = labelled(stageStatuses);
export const VerdictBadge = labelled(verdicts);
export const AdoptionBadge = labelled(adoptions);
export const ComputationBadge = labelled(computationOutcomes);

// HTTP ステータス。200 台でも応答を使えたとは限らないので、「成功」とは書かない。
export function HttpStatus({ value }: { value?: number | null }) {
  if (value == null) return <span className="board-muted">未記録</span>;
  return (
    <Badge tone={value >= 200 && value < 300 ? "plain" : "danger"}>HTTP {value}</Badge>
  );
}
