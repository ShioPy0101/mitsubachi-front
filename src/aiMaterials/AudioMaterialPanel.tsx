import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { UploadCloud } from "lucide-react";
import { Link } from "react-router-dom";
import type { DriveItem } from "../api/schemas";
import { Button } from "../components/Button";
import { uploadAiAudio } from "../drive/api";
import { AudioDrivePicker, type Folder } from "./AudioDrivePicker";
import { DriveAudioAnalysis } from "./DriveAudioAnalysis";
import {
  fetchAudioJobs,
  isAudioItem,
  isLocalAudio,
  MAX_AUDIO_SOURCES,
  queueAudioJobs,
  readAudioDrop,
} from "./audioJobs";
import type { BrowserVadResult } from "./browserVad";
import "./audioMaterials.css";

type DraftSource = { key: string; name: string; file?: File; itemId?: number };

const labels = {
  queued: "分割待機中",
  running: "音声分割中",
  completed: "素材登録完了",
  failed: "分割失敗",
};

export function AudioMaterialPanel({
  organizationId,
  canUpload,
  canSplit,
  canBrowserVad = false,
  canAnalyze = false,
  visibleItems = [],
  initialFolder,
  onClose,
}: {
  organizationId: number;
  canUpload: boolean;
  canSplit: boolean;
  canBrowserVad?: boolean;
  canAnalyze?: boolean;
  visibleItems?: DriveItem[];
  initialFolder?: Folder;
  onClose?: () => void;
}) {
  const client = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [sources, setSources] = useState<DraftSource[]>([]);
  const [destination, setDestination] = useState<Folder>(
    initialFolder ?? { id: null, name: "共有ドライブ" },
  );
  const [picker, setPicker] = useState<"source" | "destination" | null>(null);
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState<number>();
  const [submission, setSubmission] = useState<string>();
  const requestRef = useRef<{ payload: string; id: string } | null>(null);
  const analysisController = useRef<AbortController | null>(null);
  const [vadMethod, setVadMethod] = useState<"server" | "browser">("server");
  const [vadProgress, setVadProgress] = useState<number>();
  const [vadResults, setVadResults] = useState<BrowserVadResult[]>([]);
  const browserAvailable =
    canSplit &&
    canBrowserVad &&
    typeof Worker !== "undefined" &&
    typeof OfflineAudioContext !== "undefined" &&
    typeof WebAssembly !== "undefined" &&
    Boolean(globalThis.crypto?.subtle);
  const browserSelected = browserAvailable && vadMethod === "browser";
  useEffect(() => () => analysisController.current?.abort(), []);
  const headingId = onClose ? "drive-ai-panel-title" : "ai-audio-title";
  const status = useQuery({
    queryKey: ["ai-audio-jobs", organizationId, submission],
    enabled: canSplit || canAnalyze,
    queryFn: () => fetchAudioJobs(organizationId, submission),
    refetchInterval: (query) =>
      query.state.data?.some(({ state }) => state === "queued" || state === "running")
        ? 2500
        : false,
  });

  const submit = useMutation({
    mutationFn: async () => {
      const results: BrowserVadResult[] = [];
      if (browserSelected) {
        const controller = new AbortController();
        analysisController.current = controller;
        setVadProgress(0);
        try {
          const { detectBrowserSpeech } = await import("./browserVad");
          for (const entry of sources) {
            results.push(
              await detectBrowserSpeech(organizationId, entry, controller.signal),
            );
            setVadProgress(results.length);
          }
          controller.signal.throwIfAborted();
          setVadResults(results);
        } catch (error) {
          controller.signal.throwIfAborted();
          throw error;
        } finally {
          analysisController.current = null;
          setVadProgress(undefined);
        }
      }
      const savedIds: number[] = [];
      for (const entry of sources) {
        if (entry.itemId !== undefined) {
          savedIds.push(entry.itemId);
        } else if (entry.file && canUpload) {
          const item = await uploadAiAudio({
            organizationId,
            file: entry.file,
            name: entry.file.name.replace(/\.[^.]+$/, ""),
            parentId: destination.id,
            onProgress: ({ percent }) => setProgress(percent),
          });
          savedIds.push(item.id);
          setSources((current) =>
            current.map((source) =>
              source.key === entry.key
                ? { ...source, itemId: item.id, file: undefined }
                : source,
            ),
          );
        }
      }
      if (!canSplit) return undefined;
      const vad = browserSelected
        ? Object.fromEntries(savedIds.map((id, index) => [id, results[index]]))
        : undefined;
      const payload = JSON.stringify([savedIds, destination.id, vad]);
      const request =
        requestRef.current?.payload === payload
          ? requestRef.current
          : { payload, id: crypto.randomUUID() };
      requestRef.current = request;
      if (vad)
        await queueAudioJobs(organizationId, savedIds, destination.id, request.id, vad);
      else await queueAudioJobs(organizationId, savedIds, destination.id, request.id);
      return request.id;
    },
    onError: (error) => {
      if (error.name === "AbortError")
        setMessage("発話区間の検出をキャンセルしました。");
    },
    onSuccess: (requestId) => {
      setSources([]);
      setSubmission(requestId);
      setMessage(requestId ? "音声分割を予約しました。" : "元音声を保存しました。");
      requestRef.current = null;
      void client.invalidateQueries({ queryKey: ["drive-items"] });
    },
  });

  function add(accepted: DraftSource[], rejected: boolean) {
    if (submit.isPending) return;
    submit.reset();
    setVadResults([]);
    const existing = new Set(sources.map((source) => source.key));
    const fresh = accepted.filter((source) => {
      if (existing.has(source.key)) return false;
      existing.add(source.key);
      return true;
    });
    const available = MAX_AUDIO_SOURCES - sources.length;
    setSources([...sources, ...fresh.slice(0, available)]);
    setMessage(
      [
        rejected
          ? "一部の項目を追加できません。MP3、WAV、FLACの音声ファイルを選択してください。"
          : "",
        fresh.length > available
          ? `一度に追加できるのは${MAX_AUDIO_SOURCES}件までです。`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  function addDrive(items: DriveItem[], rejected = false) {
    const audio = canSplit ? items.filter(isAudioItem) : [];
    add(
      audio.map(({ id, name }) => ({ key: `drive:${id}`, name, itemId: id })),
      rejected || audio.length < items.length,
    );
  }

  function addLocal(files: File[]) {
    const audio = canUpload ? files.filter(isLocalAudio) : [];
    add(
      audio.map((file) => ({
        key: `local:${file.name}:${file.size}:${file.lastModified}`,
        name: file.name,
        file,
      })),
      audio.length < files.length,
    );
  }

  return (
    <section
      className={onClose ? "ai-audio-panel ai-audio-panel-mounted" : "ai-audio-panel"}
      aria-labelledby={headingId}
      onDragEnter={(event) => event.stopPropagation()}
      onDragLeave={(event) => event.stopPropagation()}
      onDragOver={(event) => {
        event.stopPropagation();
        event.preventDefault();
        event.dataTransfer.dropEffect = submit.isPending ? "none" : "copy";
      }}
      onDrop={(event) => {
        event.stopPropagation();
        event.preventDefault();
        const drop = readAudioDrop(event.dataTransfer, organizationId);
        if (drop.kind === "local") addLocal(drop.files);
        else {
          const items = visibleItems.filter(({ id }) => drop.ids.includes(id));
          addDrive(items, drop.ids.length === 0 || items.length !== drop.ids.length);
        }
      }}
    >
      <div className="ai-audio-panel-heading">
        <h1 id={headingId}>音声素材アップロード</h1>
        {onClose ? (
          <Button
            type="button"
            variant="secondary"
            disabled={submit.isPending}
            onClick={onClose}
          >
            閉じる
          </Button>
        ) : null}
      </div>
      <p className="ai-audio-drop-hint">音声ファイルをここにドロップできます。</p>
      {canUpload ? (
        <div className="field">
          <Button
            type="button"
            variant="secondary"
            disabled={submit.isPending}
            onClick={() => fileInput.current?.click()}
          >
            <UploadCloud size={16} aria-hidden="true" />
            端末のファイルを選択
          </Button>
          <span className="muted">MP3・WAV・FLAC</span>
          <input
            ref={fileInput}
            hidden
            aria-label="端末の音声ファイル（MP3・WAV・FLAC）"
            type="file"
            multiple
            accept=".mp3,.wav,.flac"
            disabled={submit.isPending}
            onChange={(event) => {
              addLocal(Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }}
          />
        </div>
      ) : null}
      {canSplit ? (
        <Button
          type="button"
          variant="secondary"
          disabled={submit.isPending}
          onClick={() => setPicker(picker === "source" ? null : "source")}
        >
          既存の素材から選択
        </Button>
      ) : null}
      {picker === "source" ? (
        <AudioDrivePicker
          organizationId={organizationId}
          disabled={submit.isPending}
          onItems={addDrive}
        />
      ) : null}
      <p>保存先: {destination.name}</p>
      <Button
        type="button"
        variant="secondary"
        disabled={submit.isPending}
        onClick={() => setPicker(picker === "destination" ? null : "destination")}
      >
        保存先を変更
      </Button>
      {picker === "destination" ? (
        <AudioDrivePicker
          organizationId={organizationId}
          disabled={submit.isPending}
          onFolder={(folder) => {
            setDestination(folder);
            setPicker(null);
          }}
        />
      ) : null}
      {sources.length ? (
        <ul className="ai-audio-sources">
          {sources.map((source) => (
            <li key={source.key}>
              <span>{source.name}</span>
              <Button
                type="button"
                variant="secondary"
                aria-label={`${source.name}を取り除く`}
                disabled={submit.isPending}
                onClick={() => {
                  setVadResults([]);
                  setSources((current) =>
                    current.filter(({ key }) => key !== source.key),
                  );
                }}
              >
                取り除く
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {browserAvailable ? (
        <label className="field">
          <span>発話区間の検出方式</span>
          <select
            value={vadMethod}
            disabled={submit.isPending}
            onChange={(event) => {
              setVadMethod(
                event.currentTarget.value === "browser" ? "browser" : "server",
              );
              setVadResults([]);
            }}
          >
            <option value="server">サーバーで無音を検出</option>
            <option value="browser">端末で発話を検出</option>
          </select>
        </label>
      ) : null}
      {browserSelected ? (
        <p>端末での発話検出は1ファイルにつき100 MB、2時間までです。</p>
      ) : null}
      {vadProgress !== undefined ? (
        <>
          <progress
            aria-label="発話区間の検出進捗"
            max={sources.length}
            value={vadProgress}
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() => analysisController.current?.abort()}
          >
            発話検出をキャンセル
          </Button>
        </>
      ) : null}
      {vadResults.length ? (
        <p role="status">
          発話区間 {vadResults.reduce((sum, result) => sum + result.segment_count, 0)}
          件、 合計{" "}
          {(
            vadResults.reduce((sum, result) => sum + result.speech_ms, 0) / 1000
          ).toFixed(1)}
          秒
        </p>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      {submit.isError && submit.error.name !== "AbortError" ? (
        <p role="alert">{submit.error.message}</p>
      ) : null}
      {submit.isPending && vadProgress === undefined ? (
        <progress aria-label="アップロード進捗" max={100} value={progress} />
      ) : null}
      <Button
        type="button"
        loading={submit.isPending}
        disabled={sources.length === 0}
        onClick={() => {
          setMessage("");
          setProgress(undefined);
          setVadResults([]);
          submit.mutate();
        }}
      >
        {canSplit ? "音声分割を予約" : "元音声を保存"}
      </Button>
      {status.data?.length ? (
        <ul className="ai-audio-sources" aria-label="分割状況">
          {status.data.map((job) => (
            <li key={job.id} className="ai-audio-result">
              <span>
                {job.source_name ? `${job.source_name} · ` : ""}
                {labels[job.state]}
              </span>
              {job.output_folder_id ? (
                <Link
                  to={`/organizations/${organizationId}/drive/folder/${job.output_folder_id}`}
                >
                  生成素材を開く
                </Link>
              ) : null}
              {canAnalyze && job.state === "completed" && job.output_folder_id ? (
                <DriveAudioAnalysis organizationId={organizationId} jobId={job.id} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
