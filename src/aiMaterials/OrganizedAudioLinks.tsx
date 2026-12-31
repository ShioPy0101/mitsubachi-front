import { useMutation } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { errorMessage } from "../api/errors";
import { Button } from "../components/Button";
import { useToast } from "../components/ToastProvider";
import { fetchDriveItem } from "../drive/api";
import { audioPreviewLocation } from "../drive/audioPreviewLocation";
import type { AudioJob } from "./audioJobs";

// 整理した結果への入口。素材を切り出したときは生成先のフォルダ、
// 元ファイルのまま整理したときは（生成先が無いので）音声そのものと、それが入っているフォルダ。
export function OrganizedAudioLinks({
  organizationId,
  job,
}: {
  organizationId: number;
  job: AudioJob;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const drive = `/organizations/${organizationId}/drive`;
  // 処理の後に移動されることがあるため、フォルダは開くときに確かめる。
  const openFolder = useMutation({
    mutationFn: () => fetchDriveItem(organizationId, job.source_id),
    onSuccess: ({ parent_id }) =>
      void navigate(parent_id ? `${drive}/folder/${parent_id}` : drive),
    onError: (error) => toast.show({ tone: "danger", message: errorMessage(error) }),
  });
  const options = job.processing_options;
  // 素材ごとに別のフォルダへ振り分けたときは、開くべき1つのフォルダが無い。
  const scattered = options?.folder_mode === "existing" && !options.naming_only;
  return (
    <>
      <Link
        to={audioPreviewLocation(organizationId, job.source_id, undefined, location)}
      >
        元音声を開く
      </Link>
      {job.output_folder_id ? (
        <Link to={`${drive}/folder/${job.output_folder_id}`}>保存先フォルダを開く</Link>
      ) : scattered ? null : (
        <Button
          type="button"
          variant="ghost"
          loading={openFolder.isPending}
          onClick={() => openFolder.mutate()}
        >
          保存先フォルダを開く
        </Button>
      )}
    </>
  );
}
