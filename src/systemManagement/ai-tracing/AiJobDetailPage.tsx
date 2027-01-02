import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { AdminFrame, DetailList, QueryState } from "../components/AdminScaffold";
import { AiProcessingTabs } from "./AiProcessingTabs";
import { AiRequestsTable } from "./AiRequestsTable";
import { fetchAiJob, type AiJobDetail } from "./api";
import { Badge, OutcomeBadge } from "./badges";
import { EventTimeline } from "./EventTimeline";
import { dateTime, duration, number, position } from "./format";
import { JobConditions } from "./JobConditions";
import { stageReason } from "./labels";
import { StageTimeline } from "./StageTimeline";
import { TranscriptComparison } from "./TranscriptComparison";

const materialStates: Record<string, string> = {
  trashed: "ゴミ箱",
  deleted: "完全に削除済み",
  unavailable: "別の組織へ移動済み",
};
const batchStates: Record<string, string> = {
  queued: "待機中",
  running: "処理中",
  quota_waiting: "利用枠待ち",
  completed: "完了",
  failed: "失敗",
};

function driveItem(id: number) {
  return `/system-admin/drive-items/${id}`;
}

function AudioLengths({ job }: { job: AiJobDetail }) {
  const length = (key: string) => {
    const value = job.audio[key];
    return typeof value === "number" ? duration(value) : "未記録";
  };
  const attempts = job.audio.send_attempts;
  return (
    <section className="board-section" aria-labelledby="job-audio">
      <h3 id="job-audio">音声の長さ</h3>
      <DetailList
        items={[
          { label: "元の素材", value: length("source_duration_ms") },
          {
            label:
              job.audio.material_kind === "comparison"
                ? "区間の合計"
                : "作った素材の合計",
            value: length("material_ms"),
          },
          { label: "発話区間（AIへの入力）", value: length("recognition_ms") },
          { label: "間に入れた空白", value: length("gap_ms") },
          {
            label: "送信した音声の累計",
            value: `${length("sent_audio_ms")}${typeof attempts === "number" ? `（${attempts}回、再試行を含む）` : ""}`,
          },
          { label: "前処理にかかった時間", value: length("preprocessing_ms") },
        ]}
      />
    </section>
  );
}

function Materials({ job }: { job: AiJobDetail }) {
  const { materials } = job;
  return (
    <section className="board-section" aria-labelledby="job-materials">
      <div className="board-section-header">
        <h3 id="job-materials">
          {materials.naming_only ? "元ファイルの中の区間" : "作成した素材"}
        </h3>
        <span className="board-muted">
          {number(materials.total)}件
          {materials.total > materials.data.length &&
            `（先頭の${materials.data.length}件を表示）`}
        </span>
      </div>
      {materials.data.length > 0 && (
        <details open={materials.data.length <= 10}>
          <summary>一覧を表示</summary>
          <ul className="ai-trace-list">
            {materials.data.map((item) => (
              <li key={item.id}>
                <span className="ai-trace-tabular board-muted">
                  {position(item.start_ms)} – {position(item.end_ms)}
                </span>{" "}
                {item.drive_item_id && item.name && item.state !== "unavailable" ? (
                  <Link to={driveItem(item.drive_item_id)}>{item.name}</Link>
                ) : (
                  <span>素材 {item.position}</span>
                )}{" "}
                {materialStates[item.state] && (
                  <Badge tone="plain">{materialStates[item.state]}</Badge>
                )}
                {item.error_code && (
                  <span className="board-muted"> {stageReason(item.error_code)}</span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Batches({ batches }: { batches: AiJobDetail["batches"] }) {
  if (batches.length === 0) return null;
  return (
    <section className="board-section" aria-labelledby="job-batches">
      <div className="board-section-header">
        <h3 id="job-batches">文字起こしのバッチ</h3>
        <span className="board-muted">
          録音を送信できる長さに分けた単位です。1回のリクエストに複数入ることがあります
        </span>
      </div>
      <ul className="ai-trace-list">
        {batches.map((batch) => (
          <li key={batch.id}>
            バッチ {batch.id}{" "}
            <Badge
              tone={
                batch.state === "completed"
                  ? "success"
                  : batch.state === "failed"
                    ? "danger"
                    : "active"
              }
            >
              {batchStates[batch.state] ?? batch.state}
            </Badge>{" "}
            <span className="board-muted">
              {duration(batch.duration_ms)}・素材{batch.segment_count}件・試行
              {batch.attempts}回
              {batch.next_attempt_at && `・次回 ${dateTime(batch.next_attempt_at)}`}
              {batch.quota_wait_ms > 0 &&
                `・利用枠待ち ${duration(batch.quota_wait_ms)}`}
            </span>{" "}
            {batch.request_key && (
              <Link to={`/system-admin/ai-requests/${batch.request_key}`}>
                応答を得たリクエスト {batch.request_key}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Detail({ job }: { job: AiJobDetail }) {
  const active = job.outcome === "preparing" || job.outcome === "processing";
  // 経過は件数が多いと閉じているので、計算だけを取り出して外部AIのリクエストの隣に並べる。
  const computations = job.events.filter(({ event }) => event === "computation");
  return (
    <div className="board-page">
      <section className="board-section" aria-labelledby="job-basics">
        <div className="board-section-header">
          <h3 id="job-basics">概要</h3>
          <OutcomeBadge value={job.outcome} />
          {job.error_code && <span>{stageReason(job.error_code)}</span>}
        </div>
        <DetailList
          items={[
            {
              label: "元素材",
              value: (
                <>
                  <Link to={driveItem(job.source.id)}>{job.source.name}</Link>
                  {job.source.deleted && "（削除済み）"}
                </>
              ),
            },
            {
              label: "組織",
              value: (
                <Link to={`/system-admin/organizations/${job.organization.id}`}>
                  {job.organization.name}
                </Link>
              ),
            },
            {
              label: "実行ユーザー",
              value: (
                <Link to={`/system-admin/users/${job.user.id}`}>
                  {job.user.name ?? job.user.email}
                </Link>
              ),
            },
            { label: "開始", value: dateTime(job.started_at) },
            {
              label: "終了",
              value: active
                ? "処理中"
                : job.finished_at
                  ? dateTime(job.finished_at)
                  : "未記録",
            },
            { label: "処理時間", value: active ? "—" : duration(job.elapsed_ms) },
            { label: "音声ジョブID", value: job.id },
            {
              label: "アップロードID",
              value: (
                <Link
                  to={`/system-admin/ai-jobs?id_type=submission_id&id=${job.submission_id}`}
                >
                  <code>{job.submission_id}</code>
                </Link>
              ),
            },
            {
              label: "出力フォルダ",
              value: job.output_folder ? (
                <>
                  <Link to={driveItem(job.output_folder.id)}>
                    {job.output_folder.name}
                  </Link>
                  {job.output_folder.deleted && "（削除済み）"}
                </>
              ) : (
                "なし"
              ),
            },
          ]}
        />
      </section>
      <section className="board-section" aria-labelledby="job-stages">
        <h3 id="job-stages">処理の工程</h3>
        <StageTimeline stages={job.stages} />
      </section>
      <JobConditions job={job} />
      <section className="board-section" aria-labelledby="job-requests">
        <div className="board-section-header">
          <h3 id="job-requests">関連するAIリクエスト</h3>
          <span className="board-muted">{job.requests.length}件</span>
        </div>
        {job.requests.length > 0 ? (
          <AiRequestsTable rows={job.requests} />
        ) : (
          <p className="board-muted">外部AIへのリクエストの記録はありません。</p>
        )}
      </section>
      {computations.length > 0 && (
        <section className="board-section" aria-labelledby="job-computations">
          <div className="board-section-header">
            <h3 id="job-computations">Gateway内の計算</h3>
            <span className="board-muted">外部AIへのリクエストには含みません</span>
          </div>
          <EventTimeline events={computations} />
        </section>
      )}
      <TranscriptComparison jobId={job.id} />
      <AudioLengths job={job} />
      <Materials job={job} />
      <Batches batches={job.batches} />
      <section className="board-section" aria-labelledby="job-events">
        <div className="board-section-header">
          <h3 id="job-events">経過と再試行</h3>
          <Link to={`/system-admin/ai-audit-logs?audio_job_id=${job.id}`}>
            監査ログで詳しく見る
          </Link>
        </div>
        <details open={job.events.length <= 20}>
          <summary>
            {number(job.event_count)}件のイベント
            {job.event_count > job.events.length &&
              `（新しい${job.events.length}件を表示）`}
          </summary>
          <EventTimeline events={job.events} />
        </details>
      </section>
    </div>
  );
}

export function AiJobDetailPage() {
  const id = Number(useParams().jobId);
  const query = useQuery({
    queryKey: ["system-admin", "ai-job", id],
    queryFn: ({ signal }) => fetchAiJob(id, signal),
    enabled: Number.isInteger(id) && id > 0,
  });
  return (
    <AdminFrame
      title={`AI処理 #${id || "—"}`}
      actions={<Link to="/system-admin/ai-jobs">一覧へ戻る</Link>}
    >
      <AiProcessingTabs />
      <QueryState query={query}>
        {(job) => <Detail key={job.id} job={job} />}
      </QueryState>
    </AdminFrame>
  );
}
