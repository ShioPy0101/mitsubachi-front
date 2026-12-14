import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { QueryState } from "../components/ManagementScaffold";
import { apiRequest } from "../api/client";
import { Button } from "../components/Button";
import { adminKeys } from "../systemManagement/api";
import {
  aiMembershipSettingsKey,
  invalidateAudioPreferences,
} from "./audioPreferences";

const fields = {
  cloud_audio_daily_ms: { label: "クラウド音声 日次（秒）", scale: 1000 },
  cloud_audio_monthly_ms: { label: "クラウド音声 月次（秒）", scale: 1000 },
  summary_daily_requests: { label: "クラウド補正・要約 日次（回）", scale: 1 },
  summary_monthly_requests: { label: "クラウド補正・要約 月次（回）", scale: 1 },
} as const;
const limits = z.object({
  cloud_audio_daily_ms: z.number(),
  cloud_audio_monthly_ms: z.number(),
  summary_daily_requests: z.number(),
  summary_monthly_requests: z.number(),
});
const reply = z.object({
  data: z.object({
    materials_allowed: z.boolean(),
    cloud_transcription_provider: z.enum(["whisper", "gemini_transcribe"]).optional(),
    processing_options: z.object({
      detection: z.enum(["silence", "browser_vad"]),
      transcription: z.enum(["none", "browser", "cloud"]),
      gemini: z.boolean(),
      bitrate_kbps: z.number(),
      minimum_silence_ms: z.number(),
      noise_db: z.number(),
      padding_ms: z.number(),
    }),
    models: z.object({ browser: z.string(), cloud: z.string() }),
    limits,
    maximums: limits,
  }),
});

export function AudioOrganizationSettings({
  organizationId,
}: {
  organizationId: number;
}) {
  const path = `/api/v1/system_admin/organizations/${organizationId}/ai_audio_settings`;
  const client = useQueryClient();
  const key = [...adminKeys.organization(organizationId), "audio-organizing"];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => reply.parse(await apiRequest(path)).data,
  });
  const save = useMutation({
    mutationFn: async (body: object) =>
      reply.parse(await apiRequest(path, { method: "PATCH", body })).data,
    onSuccess: async (data) => {
      client.setQueryData(key, data);
      await Promise.all([
        invalidateAudioPreferences(client, organizationId),
        client.invalidateQueries({ queryKey: aiMembershipSettingsKey(organizationId) }),
      ]);
    },
  });
  return (
    <section
      className="settings-section"
      aria-labelledby="audio-organization-settings-title"
    >
      <h3 id="audio-organization-settings-title">AI素材整理</h3>
      <QueryState query={query}>
        {({
          processing_options: options,
          cloud_transcription_provider: provider,
          limits: current,
          maximums,
          materials_allowed: allowed,
        }) => (
          <form
            className="form-stack admin-form"
            key={JSON.stringify([options, current, allowed, provider])}
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              save.mutate({
                materials_allowed: data.has("materials_allowed"),
                ...(provider && {
                  cloud_transcription_provider: data.get(
                    "cloud_transcription_provider",
                  ),
                }),
                processing_options: {
                  detection: data.get("detection"),
                  transcription: data.get("transcription"),
                  gemini: data.has("cloud_correction"),
                  bitrate_kbps: Number(data.get("bitrate_kbps")),
                  minimum_silence_ms: Number(data.get("minimum_silence_ms")),
                  noise_db: Number(data.get("noise_db")),
                  padding_ms: Number(data.get("padding_ms")),
                },
                limits: Object.fromEntries(
                  Object.entries(fields).map(([name, { scale }]) => [
                    name,
                    Math.round(Number(data.get(name)) * scale),
                  ]),
                ),
              });
            }}
          >
            <div className="form-stack">
              <label className="checkbox-field">
                <input
                  name="materials_allowed"
                  type="checkbox"
                  defaultChecked={allowed}
                  aria-describedby="audio-access-description"
                />
                <span>この組織でAI素材整理を許可する</span>
              </label>
              <p id="audio-access-description" className="field-hint">
                この設定は組織の有効な全メンバーに適用されます。
              </p>
            </div>
            <fieldset className="form-group">
              <legend>処理方式</legend>
              <label className="field">
                <span>区間の検出方式</span>
                <select name="detection" defaultValue={options.detection}>
                  <option value="silence">FFmpeg 無音検出</option>
                  <option value="browser_vad">ブラウザ発話検出（Silero VAD）</option>
                </select>
              </label>
              <label className="field">
                <span>文字起こし方式</span>
                <select name="transcription" defaultValue={options.transcription}>
                  <option value="none">文字起こしなし</option>
                  <option value="browser">ブラウザ（モデルを自動選択）</option>
                  <option value="cloud">クラウド</option>
                </select>
              </label>
              {provider && (
                <label className="field">
                  <span>クラウド文字起こしのプロバイダー</span>
                  <select name="cloud_transcription_provider" defaultValue={provider}>
                    <option value="whisper">Workers AI / Whisper</option>
                    <option value="gemini_transcribe">Gemini Transcribe</option>
                  </select>
                </label>
              )}
              <label className="checkbox-field">
                <input
                  name="cloud_correction"
                  type="checkbox"
                  defaultChecked={options.gemini}
                />
                <span>クラウドで文字起こしを補正し、分割済みMP3を自動命名する</span>
              </label>
            </fieldset>
            <details className="settings-details">
              <summary>音声分割と使用量上限</summary>
              <div className="form-grid">
                <label className="field">
                  <span>MP3ビットレート（kbps）</span>
                  <select name="bitrate_kbps" defaultValue={options.bitrate_kbps}>
                    {[64, 96, 128, 192].map((rate) => (
                      <option key={rate}>{rate}</option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>無音閾値（dB）</span>
                  <input
                    name="noise_db"
                    type="number"
                    min={-80}
                    max={-10}
                    required
                    defaultValue={options.noise_db}
                  />
                </label>
                <label className="field">
                  <span>最小無音時間（ms）</span>
                  <input
                    name="minimum_silence_ms"
                    type="number"
                    min={100}
                    max={5000}
                    required
                    defaultValue={options.minimum_silence_ms}
                  />
                </label>
                <label className="field">
                  <span>各区間の余白（ms）</span>
                  <input
                    name="padding_ms"
                    type="number"
                    min={0}
                    max={1000}
                    required
                    defaultValue={options.padding_ms}
                  />
                </label>
                {(Object.keys(fields) as (keyof typeof fields)[]).map((name) => (
                  <label className="field" key={name}>
                    <span>{fields[name].label}</span>
                    <input
                      name={name}
                      type="number"
                      required
                      min={0}
                      max={maximums[name] / fields[name].scale}
                      step={1 / fields[name].scale}
                      defaultValue={current[name] / fields[name].scale}
                    />
                  </label>
                ))}
              </div>
            </details>
            <div className="settings-actions">
              <Button type="submit" loading={save.isPending}>
                AI素材整理の設定を保存
              </Button>
            </div>
            {save.isSuccess && (
              <p className="field-hint" role="status">
                AI素材整理の設定を保存しました。
              </p>
            )}
            {save.isError && <p role="alert">{save.error.message}</p>}
          </form>
        )}
      </QueryState>
    </section>
  );
}
