import { collectionStage, collectionStages, type AudioJob } from "./audioJobs";

const permanentErrors = new Set([
  "source_unavailable",
  "retry_limit",
  "gateway_authentication_failed",
]);
const errorMessages: Record<string, string> = {
  source_unavailable:
    "元素材、生成先、アクセス権限を確認してから、新しい処理を開始してください。",
  retry_limit: "再試行の上限に達しました。素材と組織の設定を確認してください。",
  gateway_authentication_failed:
    "AIサービスの認証に失敗しました。システム管理者に連絡してください。",
  storage_limit_exceeded:
    "テナントの保存容量の上限に達したため、結果を保存できませんでした。不要なファイルを完全に削除してから再試行してください。",
  analysis_limit:
    "AI利用上限に達しました。上限がリセットされてから再試行してください。",
  worker_timeout:
    "制限時間内に処理が完了しませんでした。時間をおいて再試行してください。",
};

export function canRetryAudioError(code: string | null | undefined) {
  return !code || !permanentErrors.has(code);
}

export function audioJobFailure(job: AudioJob, local?: string) {
  // 利用枠待ちを取り消したジョブは失敗ではない（再開すると残りの工程も確かめ直す）。
  if (job.quota_wait_cancelled && !local) return;
  const transcribes = job.processing_options?.transcription !== "none";
  // 文字起こしバッチの失敗が残っている間は、全体補正の失敗はその結果にすぎない。
  // 原因である文字起こしを表示し、再試行もそちらに向ける。
  const collection =
    transcribes &&
    job.collection_review?.state === "failed" &&
    job.transcription_retryable == null;
  const issue = job.failure;
  const code = issue?.code ?? job.error_code ?? job.collection_review?.error_code;
  const stage =
    issue?.stage ??
    (job.error_code === "browser_vad_failed" ||
    job.split_stage === "detecting" ||
    job.browser_vad_pending
      ? "detection"
      : job.state === "failed"
        ? "split"
        : collection
          ? "collection"
          : "transcription");
  if (
    !local &&
    !issue &&
    job.state !== "failed" &&
    !collection &&
    !(transcribes && job.failed_count)
  )
    return;

  const label = {
    detection: "発話検出",
    split: "素材分割",
    transcription: "文字起こし",
    summary: "AI補正",
    collection:
      job.processing_options?.collection_pipeline === "two_stage"
        ? collectionStages[Math.min(collectionStage(job), 2)]
        : "全体補正",
  }[stage];
  const retryable =
    issue?.retryable ??
    (stage === "transcription" ? job.transcription_retryable : undefined) ??
    canRetryAudioError(code);
  return {
    label,
    message:
      (code && Object.hasOwn(errorMessages, code) ? errorMessages[code] : undefined) ??
      local ??
      (retryable
        ? "完了済みの結果は保存されています。時間をおいて再試行してください。"
        : "設定と素材を確認してください。"),
    retryable,
  };
}
