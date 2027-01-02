import { readComputation } from "./computation";
import { ComputationRecord } from "./ComputationRecord";
import { dateTime } from "./format";
import {
  events as eventLabels,
  failureClasses,
  failureReasons,
  operations,
  stageReason,
} from "./labels";

type Event = {
  id: number;
  event: string;
  operation: string;
  created_at: string;
  details: Record<string, unknown>;
};

function facts(details: Record<string, unknown>) {
  const text = (key: string) =>
    typeof details[key] === "string" ? details[key] : undefined;
  const value = (key: string) =>
    typeof details[key] === "number" ? details[key] : undefined;
  const code = text("failure_code") ?? text("reason");
  const kind = text("failure_class");
  const wait = value("retry_delay_seconds") ?? value("retry_after_seconds");
  const retry = value("retry_attempt") ?? value("retry_count");
  return [
    code && (failureReasons[code] ?? stageReason(code)),
    kind && failureClasses[kind as keyof typeof failureClasses],
    value("provider_status") !== undefined && `提供元 HTTP ${value("provider_status")}`,
    value("gateway_status") !== undefined && `Gateway HTTP ${value("gateway_status")}`,
    value("batch_id") !== undefined && `バッチ ${value("batch_id")}`,
    !!retry && `再試行 ${retry}回目`,
    wait !== undefined && `${wait}秒後に再開`,
    value("saved_count") !== undefined && `${value("saved_count")}件を保存`,
  ].filter((item): item is string => !!item);
}

// 記録されたイベントを、起きた順に並べる。
export function EventTimeline({ events }: { events: Event[] }) {
  if (events.length === 0) return <p className="board-muted">記録がありません。</p>;
  return (
    <ol className="ai-trace-events">
      {events.map((event) => {
        const computation = readComputation(event.details);
        return (
          <li key={event.id}>
            <time dateTime={event.created_at}>{dateTime(event.created_at)}</time>
            <div>
              <strong>{eventLabels[event.event] ?? event.event}</strong>{" "}
              <span className="board-muted">
                {operations[event.operation] ?? event.operation}
              </span>
              {computation && <ComputationRecord value={computation} />}
              {facts(event.details).length > 0 && (
                <div className="board-muted">{facts(event.details).join("・")}</div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
