import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../api/errors";
import { Button } from "../components/Button";
import type { BrowserTranscriptionLanguage } from "./browserTranscription";
import { driveKeys } from "../drive/api";
import {
  fetchDriveAudioAnalyses,
  requestDriveAudioAnalysis,
  type AudioAnalysisRequest,
} from "./driveAudioAnalysisApi";

const active = (state?: string) => state === "queued" || state === "running";
const unavailable = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status);

export function DriveAudioAnalysis({
  organizationId,
  jobId,
}: {
  organizationId: number;
  jobId: number;
}) {
  const labelId = useId();
  const client = useQueryClient();
  const queryKey = ["drive-audio-analyses", organizationId, jobId];
  const [opened, setOpened] = useState(false);
  const [selection, setSelection] = useState<number>();
  const [method, setMethod] = useState<"browser" | "cloud">();
  const [browserLanguage, setBrowserLanguage] =
    useState<BrowserTranscriptionLanguage>("ja");
  const [progress, setProgress] = useState<string>();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const query = useQuery({
    queryKey,
    queryFn: () => fetchDriveAudioAnalyses(organizationId, jobId),
    enabled: opened,
    refetchInterval: (query) =>
      query.state.data?.data.some(
        ({ analysis }) =>
          active(analysis?.transcription_state) || active(analysis?.summary_state),
      )
        ? 2000
        : false,
  });
  const selectionData =
    query.data?.data.find(({ id }) => id === selection) ?? query.data?.data[0];
  const saved = selectionData?.analysis;
  const invalidTranscript = saved?.transcription_invalid === true;
  const canCorrect = query.data?.available.summary === true;
  const correctionStatus = saved?.summary?.correction_status;
  const correctedTranscript = saved?.corrected_transcription;
  const showCorrection = Boolean(
    correctedTranscript || canCorrect || (saved && saved.summary_state !== "idle"),
  );
  const completedName =
    saved?.summary_state === "succeeded" ? selectionData?.name : null;
  useEffect(() => {
    if (completedName)
      void client.invalidateQueries({ queryKey: driveKeys.all(organizationId) });
  }, [client, completedName, organizationId]);
  const browser =
    query.data?.available.browser_transcription &&
    typeof Worker !== "undefined" &&
    typeof OfflineAudioContext !== "undefined" &&
    Boolean(globalThis.crypto?.subtle);
  const cloud = query.data?.available.transcription;
  const chosen =
    method === "browser" && browser
      ? "browser"
      : method === "cloud" && cloud
        ? "cloud"
        : browser
          ? "browser"
          : cloud
            ? "cloud"
            : undefined;

  const submit = useMutation({
    mutationFn: ({
      segmentId,
      driveItemId,
      operation,
    }: {
      segmentId: number;
      driveItemId: number;
      operation: AudioAnalysisRequest["operation"];
    }) => {
      if (operation !== "browser_transcription") {
        return requestDriveAudioAnalysis(organizationId, jobId, {
          operation,
          segment_id: segmentId,
          ...(operation === "transcription" && canCorrect
            ? { correct_transcription: true }
            : {}),
        });
      }
      return saveBrowserResult(segmentId, driveItemId);
    },
    onSettled: () => client.invalidateQueries({ queryKey }),
  });

  async function saveBrowserResult(segmentId: number, driveItemId: number) {
    const abort = new AbortController();
    controller.current = abort;
    setProgress("端末の文字起こしを準備しています。");
    try {
      const { transcribeInBrowser } = await import("./browserTranscription");
      const result = await transcribeInBrowser(
        organizationId,
        driveItemId,
        browserLanguage,
        abort.signal,
        setProgress,
      );
      abort.signal.throwIfAborted();
      return await requestDriveAudioAnalysis(organizationId, jobId, {
        ...result,
        operation: "browser_transcription",
        segment_id: segmentId,
        ...(canCorrect ? { correct_transcription: true } : {}),
      });
    } finally {
      controller.current = null;
      setProgress(undefined);
    }
  }

  const busy =
    submit.isPending ||
    active(saved?.transcription_state) ||
    active(saved?.summary_state);
  function trigger(operation: AudioAnalysisRequest["operation"]) {
    if (selectionData) {
      submit.mutate({
        segmentId: selectionData.id,
        driveItemId: selectionData.drive_item_id,
        operation,
      });
    }
  }

  if (!opened) {
    return (
      <Button type="button" variant="secondary" onClick={() => setOpened(true)}>
        文字起こし・要約
      </Button>
    );
  }

  if (unavailable(query.error) || unavailable(submit.error)) {
    return (
      <p className="ai-audio-analysis" role="alert">
        この解析を表示できません。ログイン中のアカウントと選択中の組織を確認してください。
      </p>
    );
  }

  return (
    <section className="ai-audio-analysis" aria-label="文字起こしと要約">
      {query.isPending ? <p role="status">分割済み素材を取得しています。</p> : null}
      {query.isError ? <p role="alert">{query.error.message}</p> : null}
      {query.data?.data.length === 0 ? <p>分割済み音声がありません。</p> : null}
      {selectionData ? (
        <>
          <label className="field" htmlFor={labelId}>
            解析する分割済みMP3
          </label>
          <select
            id={labelId}
            value={selectionData.id}
            disabled={submit.isPending}
            onChange={(event) => {
              setSelection(Number(event.currentTarget.value));
              submit.reset();
            }}
          >
            {query.data?.data.map(({ id, name, start_ms, end_ms }) => (
              <option key={id} value={id}>
                {name}（{(start_ms / 1000).toFixed(1)}〜{(end_ms / 1000).toFixed(1)}秒）
              </option>
            ))}
          </select>
          {chosen ? (
            <>
              <label className="field" htmlFor={labelId + "-method"}>
                文字起こし方式
              </label>
              <select
                id={labelId + "-method"}
                value={chosen}
                disabled={busy}
                onChange={(event) => {
                  setMethod(event.currentTarget.value as "browser" | "cloud");
                }}
              >
                {browser ? <option value="browser">端末で実行</option> : null}
                {cloud ? <option value="cloud">Workers AIで実行</option> : null}
              </select>
              {chosen === "browser" ? (
                <>
                  <label className="field">
                    文字起こしの言語
                    <select
                      value={browserLanguage}
                      disabled={busy}
                      onChange={(event) =>
                        setBrowserLanguage(
                          event.currentTarget.value === "en" ? "en" : "ja",
                        )
                      }
                    >
                      <option value="ja">日本語</option>
                      <option value="en">英語</option>
                    </select>
                  </label>
                  <p>初回はWhisperモデルを読み込みます。</p>
                </>
              ) : (
                <p>
                  送信する音声の目安{" "}
                  {(
                    Math.ceil((selectionData.end_ms - selectionData.start_ms) / 100) /
                    10
                  ).toFixed(1)}
                  秒
                </p>
              )}
              <Button
                type="button"
                disabled={
                  busy ||
                  (chosen === "cloud" &&
                    saved?.transcription_state === "succeeded" &&
                    saved.transcription_method === "cloud")
                }
                onClick={() =>
                  trigger(
                    chosen === "browser" ? "browser_transcription" : "transcription",
                  )
                }
              >
                {invalidTranscript || saved?.transcription_state === "failed"
                  ? "文字起こしを再試行"
                  : canCorrect
                    ? "文字起こし・鉄道補正を実行"
                    : "文字起こしを実行"}
              </Button>
              {canCorrect ? (
                <p>
                  文字起こし後、Geminiにテキストを送り、鉄道放送の補正・命名・要約を行います。
                </p>
              ) : null}
            </>
          ) : null}
          {query.data?.available.summary &&
          !invalidTranscript &&
          saved?.transcription_state === "succeeded" &&
          saved?.transcription &&
          !active(saved.summary_state) &&
          correctionStatus !== "applied" &&
          correctionStatus !== "non_transit" ? (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => trigger("summary")}
            >
              {saved.summary_state === "failed" || correctionStatus === "not_applied"
                ? "鉄道補正・命名・要約を再試行"
                : "鉄道補正・命名・要約を実行"}
            </Button>
          ) : null}
        </>
      ) : null}
      {progress ? (
        <div>
          <p role="status">{progress}</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => controller.current?.abort()}
          >
            キャンセル
          </Button>
        </div>
      ) : null}
      {active(saved?.transcription_state) ? (
        <p role="status">
          {saved?.transcription_state === "queued"
            ? "文字起こしを待機しています。"
            : "文字起こし中です。"}
        </p>
      ) : null}
      {active(saved?.summary_state) ? (
        <p role="status">
          {saved?.summary_state === "queued"
            ? "鉄道補正を待機しています。"
            : "鉄道補正・命名・要約を実行しています。"}
        </p>
      ) : null}
      {submit.isError && submit.error.name !== "AbortError" ? (
        <p role="alert">{submit.error.message}</p>
      ) : null}
      {saved?.error_code ? (
        <p role="alert">
          {saved.error_code === "analysis_limit"
            ? "Geminiの利用上限に達しました。"
            : "処理に失敗しました。必要な段階を再試行できます。"}
        </p>
      ) : null}
      {invalidTranscript ? (
        <p role="alert">
          以前の端末文字起こしに異常がありました。命名・要約の前に文字起こしを再実行してください。
        </p>
      ) : null}
      {!invalidTranscript && saved?.transcription_state === "succeeded" ? (
        <>
          {showCorrection ? (
            <>
              <h3>文字起こし（Gemini補正後）</h3>
              {correctedTranscript ? (
                <p>{correctedTranscript}</p>
              ) : !active(saved.summary_state) ? (
                <p role="status">
                  {!saved.transcription
                    ? "認識できた発話はありません。"
                    : correctionStatus === "non_transit"
                      ? "鉄道放送と判定されなかったため、補正後の本文はありません。"
                      : correctionStatus === "not_applied"
                        ? "鉄道補正を適用できませんでした。"
                        : "Gemini補正後の本文はまだありません。"}
                </p>
              ) : null}
              {saved.transcription ? (
                <details>
                  <summary>Whisperの原文</summary>
                  <p>{saved.transcription_model}</p>
                  <p>{saved.transcription}</p>
                </details>
              ) : null}
            </>
          ) : (
            <>
              <h3>文字起こし（Whisperの原文）</h3>
              <p>{saved.transcription_model}</p>
              <p>{saved.transcription || "認識できた発話はありません。"}</p>
            </>
          )}
        </>
      ) : null}
      {!invalidTranscript && saved?.summary ? (
        <>
          <h3>要約</h3>
          <p>{saved.summary_model}</p>
          <p>{saved.summary.summary}</p>
          <p>カテゴリ {saved.summary.category || "—"}</p>
          <p>キーワード {saved.summary.keywords.join("、") || "—"}</p>
          <p>固有表現 {saved.summary.entities.join("、") || "—"}</p>
        </>
      ) : null}
      {query.data ? (
        <p>
          今月のクラウド送信時間 本人{" "}
          {Math.ceil(query.data.usage.monthly.membership_audio_ms / 1000)}秒 / 組織{" "}
          {Math.ceil(query.data.usage.monthly.organization_audio_ms / 1000)}秒
        </p>
      ) : null}
    </section>
  );
}
