import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { Button } from "../components/Button";
import { ErrorState } from "../components/ErrorState";
import { LoadingIndicator } from "../components/LoadingIndicator";
import { fetchDriveItems, uploadAiAudio } from "../drive/api";
import { useOrganizationFlags } from "../featureFlags/api";

export function AudioUploadPage() {
  const organizationId = Number(useParams().organizationId);
  const flags = useOrganizationFlags(
    Number.isSafeInteger(organizationId) ? organizationId : null,
  );
  if (!Number.isSafeInteger(organizationId) || organizationId < 1)
    return <Navigate to="/403" replace />;
  if (flags.isPending) return <LoadingIndicator label="利用権限を確認しています" />;
  if (flags.isError) {
    return (
      <ErrorState message={flags.error.message} onRetry={() => void flags.refetch()} />
    );
  }
  if (!flags.data.ai_materials.upload) return <Navigate to="/403" replace />;
  return <AudioUploadForm key={organizationId} organizationId={organizationId} />;
}

function AudioUploadForm({ organizationId }: { organizationId: number }) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [folders, setFolders] = useState<{ id: number; name: string }[]>([]);
  const [progress, setProgress] = useState<number | undefined>();
  const [validation, setValidation] = useState("");
  const parentId = folders.at(-1)?.id ?? null;
  const directory = useQuery({
    queryKey: ["ai-audio-destination", organizationId, parentId],
    queryFn: () => fetchDriveItems(organizationId, parentId),
  });
  const upload = useMutation({
    mutationFn: (source: File) =>
      uploadAiAudio({
        organizationId,
        file: source,
        name: source.name.replace(/\.[^.]+$/, ""),
        parentId,
        onProgress: ({ percent }) => setProgress(percent),
      }),
    onSuccess: () => {
      setFile(null);
      void queryClient.invalidateQueries({ queryKey: ["drive-items", organizationId] });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ["organization-feature-flags"] });
    },
  });

  function select(source?: File) {
    if (upload.isPending) return;
    upload.reset();
    setProgress(undefined);
    const accepted =
      source && /\.(mp3|wav|flac)$/i.test(source.name) && source.size > 0;
    setFile(accepted ? source : null);
    setValidation(
      source && !accepted ? "空でないMP3、WAV、FLACを指定してください。" : "",
    );
  }

  return (
    <section aria-labelledby="ai-audio-title">
      <h1 id="ai-audio-title">音声素材アップロード</h1>
      <form
        className="form-stack admin-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (file && !upload.isPending) upload.mutate(file);
        }}
      >
        <div
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            select(event.dataTransfer.files[0]);
          }}
        >
          <label className="field">
            <span>音声ファイル（MP3・WAV・FLAC）</span>
            <input
              type="file"
              accept=".mp3,.wav,.flac"
              disabled={upload.isPending}
              onChange={(event) => {
                select(event.currentTarget.files?.[0]);
                event.currentTarget.value = "";
              }}
            />
          </label>
          <p>ここに音声ファイルをドラッグして選択できます。</p>
          {file ? <p>{file.name}</p> : null}
        </div>
        <div>
          <p>
            保存先: {["共有ドライブ", ...folders.map(({ name }) => name)].join(" / ")}
          </p>
          {folders.length ? (
            <Button
              type="button"
              variant="secondary"
              disabled={upload.isPending}
              onClick={() => setFolders(folders.slice(0, -1))}
            >
              親フォルダへ
            </Button>
          ) : null}
          {directory.isError ? (
            <p role="alert">フォルダを読み込めませんでした。</p>
          ) : null}
          <label className="field">
            <span>子フォルダへ移動</span>
            <select
              value=""
              disabled={upload.isPending || directory.isPending}
              onChange={(event) => {
                const folder = directory.data?.find(
                  ({ id }) => String(id) === event.target.value,
                );
                if (folder) setFolders([...folders, folder]);
              }}
            >
              <option value="">フォルダを選択</option>
              {directory.data
                ?.filter(({ item_type }) => item_type === "directory")
                .map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        {validation ? <p role="alert">{validation}</p> : null}
        {upload.isError ? <p role="alert">{upload.error.message}</p> : null}
        {upload.isSuccess ? <p role="status">元音声を保存しました。</p> : null}
        {upload.isPending ? (
          <progress aria-label="アップロード進捗" max={100} value={progress} />
        ) : null}
        <Button type="submit" loading={upload.isPending} disabled={!file}>
          アップロード
        </Button>
      </form>
    </section>
  );
}
