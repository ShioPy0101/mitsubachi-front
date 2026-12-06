import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { DriveItem } from "../api/schemas";
import { Button } from "../components/Button";
import { uploadAiAudio } from "../drive/api";
import { AudioDrivePicker, type Folder } from "./AudioDrivePicker";
import {
  fetchAudioJobs,
  isAudioItem,
  isLocalAudio,
  MAX_AUDIO_SOURCES,
  queueAudioJobs,
  readAudioDrop,
} from "./audioJobs";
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
  visibleItems = [],
  initialFolder,
  onClose,
}: {
  organizationId: number;
  canUpload: boolean;
  canSplit: boolean;
  visibleItems?: DriveItem[];
  initialFolder?: Folder;
  onClose?: () => void;
}) {
  const client = useQueryClient();
  const [sources, setSources] = useState<DraftSource[]>([]);
  const [destination, setDestination] = useState<Folder>(
    initialFolder ?? { id: null, name: "共有ドライブ" },
  );
  const [picker, setPicker] = useState<"source" | "destination" | null>(null);
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState<number>();
  const [submission, setSubmission] = useState<string>();
  const requestRef = useRef<{ payload: string; id: string } | null>(null);
  const headingId = onClose ? "drive-ai-panel-title" : "ai-audio-title";
  const status = useQuery({
    queryKey: ["ai-audio-jobs", organizationId, submission],
    enabled: Boolean(submission),
    queryFn: () => fetchAudioJobs(organizationId, submission ?? ""),
    refetchInterval: (query) =>
      query.state.data?.some(({ state }) => state === "queued" || state === "running")
        ? 2500
        : false,
  });

  const submit = useMutation({
    mutationFn: async () => {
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
      const payload = JSON.stringify([savedIds, destination.id]);
      const request =
        requestRef.current?.payload === payload
          ? requestRef.current
          : { payload, id: crypto.randomUUID() };
      requestRef.current = request;
      await queueAudioJobs(organizationId, savedIds, destination.id, request.id);
      return request.id;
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
        <label className="field">
          <span>端末の音声ファイル（MP3・WAV・FLAC）</span>
          <input
            type="file"
            multiple
            accept=".mp3,.wav,.flac"
            disabled={submit.isPending}
            onChange={(event) => {
              addLocal(Array.from(event.currentTarget.files ?? []));
              event.currentTarget.value = "";
            }}
          />
        </label>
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
                onClick={() =>
                  setSources((current) =>
                    current.filter(({ key }) => key !== source.key),
                  )
                }
              >
                取り除く
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      {submit.isError ? <p role="alert">{submit.error.message}</p> : null}
      {submit.isPending ? (
        <progress aria-label="アップロード進捗" max={100} value={progress} />
      ) : null}
      <Button
        type="button"
        loading={submit.isPending}
        disabled={sources.length === 0}
        onClick={() => {
          setMessage("");
          setProgress(undefined);
          submit.mutate();
        }}
      >
        {canSplit ? "音声分割を予約" : "元音声を保存"}
      </Button>
      {status.data?.length ? (
        <ul className="ai-audio-sources" aria-label="分割状況">
          {status.data.map((job) => (
            <li key={job.id}>
              <span>{labels[job.state]}</span>
              {job.output_folder_id ? (
                <Link
                  to={`/organizations/${organizationId}/drive/folder/${job.output_folder_id}`}
                >
                  生成素材を開く
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
