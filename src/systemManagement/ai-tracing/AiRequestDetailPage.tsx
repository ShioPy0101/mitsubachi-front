import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { AdminFrame, DetailList, QueryState } from "../components/AdminScaffold";
import { AiProcessingTabs } from "./AiProcessingTabs";
import { fetchAiRequest, type AiRequestDetail } from "./api";
import { AnswerRecovery } from "./AnswerRecovery";
import { AdoptionBadge, HttpStatus, OutcomeBadge, VerdictBadge } from "./badges";
import { EventTimeline } from "./EventTimeline";
import { dateTime, duration, number } from "./format";
import { failureClasses, failureReasons, providers, requestKind } from "./labels";
import { RequestContent } from "./RequestContent";
import { SentAudio } from "./SentAudio";

const validationStages: Record<string, string> = {
  body: "本文の受信",
  json: "JSONとしての読み取り",
  schema: "応答の形式",
  provider_state: "提供元が返した状態",
  content: "応答の内容",
};

function Validation({ value }: { value: AiRequestDetail["validation"] }) {
  if (!value) return null;
  return (
    <div>
      <div>
        止めた検査：{validationStages[value.stage ?? ""] ?? value.stage ?? "—"}
        {value.detail ? `（${value.detail}）` : ""}
      </div>
      {value.issues?.map((issue, index) => (
        <div key={index} className="board-muted">
          <code>{issue.path || "（全体）"}</code> {issue.code}
          {issue.expected?.length ? `・期待した値 ${issue.expected.join("、")}` : ""}
        </div>
      ))}
    </div>
  );
}

// 6つのステータスは独立に起こるので、1つの成否にまとめずに並べる。
function Statuses({ request }: { request: AiRequestDetail }) {
  const { statuses } = request;
  const unusable = statuses.gateway_verdict === "unusable";
  return (
    <section className="board-section" aria-labelledby="request-statuses">
      <div className="board-section-header">
        <h3 id="request-statuses">応答ステータス</h3>
        <span className="board-muted">それぞれ別の段階の結果です</span>
      </div>
      <DetailList
        items={[
          {
            label: "提供元のHTTP",
            value: <HttpStatus value={statuses.provider_http} />,
          },
          {
            label: "提供元の応答内の状態",
            value: statuses.provider_state ?? (
              <span className="board-muted">
                {statuses.provider_state_absent
                  ? "応答に状態の項目がありません"
                  : "未記録"}
              </span>
            ),
          },
          {
            label: "GatewayのHTTP",
            value: <HttpStatus value={statuses.gateway_http} />,
          },
          {
            label: "Gatewayの解析・検証",
            value: (
              <>
                <VerdictBadge value={statuses.gateway_verdict} />
                {statuses.failure_code && (
                  <div>
                    {failureReasons[statuses.failure_code] ?? "理由"}{" "}
                    <code>{statuses.failure_code}</code>
                  </div>
                )}
                {statuses.failure_class && (
                  <div className="board-muted">
                    区分{" "}
                    {failureClasses[
                      statuses.failure_class as keyof typeof failureClasses
                    ] ?? statuses.failure_class}
                  </div>
                )}
                <Validation value={request.validation} />
                {unusable && !request.validation && (
                  <div className="board-muted">
                    どの検査で止まったかは記録されていません
                  </div>
                )}
              </>
            ),
          },
          {
            label: "みつばちでの採用・保存",
            value: <AdoptionBadge value={statuses.adoption} />,
          },
          {
            label: "ジョブ全体の結果",
            value: request.jobs.length ? (
              <ul className="ai-trace-list">
                {request.jobs.map((job) => (
                  <li key={job.id}>
                    <OutcomeBadge value={job.outcome} />{" "}
                    <Link to={`/system-admin/ai-jobs/${job.id}`}>
                      #{job.id} {job.source_name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              "—"
            ),
          },
        ]}
      />
    </section>
  );
}

function Detail({ request }: { request: AiRequestDetail }) {
  return (
    <div className="board-page">
      <Statuses request={request} />
      <section className="board-section" aria-labelledby="request-basics">
        <h3 id="request-basics">基本情報</h3>
        <DetailList
          items={[
            {
              label: "処理種別",
              value: requestKind(request.operation, request.stage),
            },
            {
              label: "提供元・モデル",
              value: `${request.provider ? (providers[request.provider] ?? request.provider) : "未記録"}・${request.model ?? "モデル未記録"}`,
            },
            {
              label: "リクエスト日時",
              value: request.sent_at
                ? dateTime(request.sent_at)
                : `未記録（記録を保存した時刻 ${dateTime(request.recorded_at)}）`,
            },
            {
              label: "応答日時",
              value: request.responded_at ? dateTime(request.responded_at) : "未記録",
            },
            {
              label: "所要時間",
              value:
                request.elapsed_ms == null
                  ? "未記録"
                  : `${duration(request.elapsed_ms)}${request.elapsed_basis === "gateway_call" ? "（Gatewayとの通信を含む）" : ""}`,
            },
            {
              label: "入力 / 出力トークン",
              value:
                request.input_tokens == null && request.output_tokens == null
                  ? "未記録"
                  : `${number(request.input_tokens)} / ${number(request.output_tokens)}`,
            },
            { label: "リクエストID", value: <code>{request.key}</code> },
            {
              label: "GatewayリクエストID",
              value: request.gateway_request_id ? (
                <code>{request.gateway_request_id}</code>
              ) : (
                "未記録"
              ),
            },
            {
              label: "提供元リクエストID",
              value: request.provider_request_id ? (
                <code>{request.provider_request_id}</code>
              ) : (
                "未記録"
              ),
            },
            ...(request.gateway_call && request.gateway_call.count > 1
              ? [
                  {
                    label: "同じGatewayリクエストの呼び出し",
                    value: `${request.gateway_call.count}回のうち${request.gateway_call.position}回目。上の結果はこの呼び出しだけのものです`,
                  },
                ]
              : []),
            { label: "組織", value: request.organization?.name },
            {
              label: "まとめて送った単位",
              value: request.dispatch ? (
                <>
                  <code>{request.dispatch.id}</code>
                  {request.dispatch.size ? `（${request.dispatch.size}件）` : ""}
                </>
              ) : (
                "なし（単独で送信）、または未記録"
              ),
            },
          ]}
        />
      </section>
      {request.recovery && (
        <AnswerRecovery recovery={request.recovery} audio={request.audio} />
      )}
      <RequestContent request={request} />
      {request.audio && <SentAudio audio={request.audio} />}
      <section className="board-section" aria-labelledby="request-attempts">
        <div className="board-section-header">
          <h3 id="request-attempts">同じ録音・同じ処理のリクエスト</h3>
          <span className="board-muted">再試行を含め、古い順</span>
        </div>
        <ol className="ai-trace-events">
          {request.attempts.map((attempt) => (
            <li key={attempt.key} aria-current={attempt.current || undefined}>
              <time dateTime={attempt.recorded_at}>
                {dateTime(attempt.recorded_at)}
              </time>
              <div>
                {attempt.current ? (
                  <strong>{attempt.key}（表示中）</strong>
                ) : (
                  <Link to={`/system-admin/ai-requests/${attempt.key}`}>
                    {attempt.key}
                  </Link>
                )}{" "}
                <VerdictBadge value={attempt.verdict} />{" "}
                <span className="board-muted">{attempt.model}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section className="board-section" aria-labelledby="request-events">
        <h3 id="request-events">Gatewayリクエスト全体のイベント</h3>
        <EventTimeline events={request.events} />
      </section>
    </div>
  );
}

export function AiRequestDetailPage() {
  const { requestKey = "" } = useParams();
  const query = useQuery({
    queryKey: ["system-admin", "ai-request", requestKey],
    queryFn: ({ signal }) => fetchAiRequest(requestKey, signal),
  });
  return (
    <AdminFrame
      title={`AIリクエスト ${requestKey}`}
      actions={<Link to="/system-admin/ai-requests">一覧へ戻る</Link>}
    >
      <AiProcessingTabs />
      <QueryState query={query}>
        {(request) => <Detail key={request.key} request={request} />}
      </QueryState>
    </AdminFrame>
  );
}
