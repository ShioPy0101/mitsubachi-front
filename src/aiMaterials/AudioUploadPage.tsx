import { Link, Navigate, useParams } from "react-router-dom";
import { ErrorState } from "../components/ErrorState";
import { LoadingIndicator } from "../components/LoadingIndicator";
import { useOrganizationFlags } from "../featureFlags/api";
import { AudioMaterialPanel } from "./AudioMaterialPanel";

export function AudioUploadPage() {
  const organizationId = Number(useParams().organizationId);
  const valid = Number.isSafeInteger(organizationId) && organizationId > 0;
  const flags = useOrganizationFlags(valid ? organizationId : null);
  if (!valid) return <Navigate to="/403" replace />;
  if (flags.isPending) return <LoadingIndicator label="利用権限を確認しています" />;
  if (flags.isError)
    return (
      <ErrorState message={flags.error.message} onRetry={() => void flags.refetch()} />
    );
  const access = flags.data.ai_materials;
  if (!access.upload && !access.split && !access.analyze)
    return <Navigate to="/403" replace />;
  return (
    <div className="ai-audio-screen">
      <Link to={`/organizations/${organizationId}/drive`}>共有ドライブへ戻る</Link>
      <AudioMaterialPanel
        key={organizationId}
        organizationId={organizationId}
        canUpload={access.upload}
        canSplit={access.split}
        canAnalyze={
          access.analyze &&
          flags.data.flags.audio_material_management === true &&
          !!(
            flags.data.flags.audio_browser_transcription ||
            flags.data.flags.audio_cloud_transcription ||
            flags.data.flags.audio_ai_summary
          )
        }
        canBrowserVad={flags.data.flags.audio_browser_vad === true}
      />
    </div>
  );
}
