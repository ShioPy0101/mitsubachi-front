import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { apiRequest } from "../../api/client";
import { Button } from "../../components/Button";
import { QueryState } from "../components/AdminScaffold";

const optionsSchema = z.object({
  enabled: z.boolean(),
  detection: z.enum(["silence", "browser_vad"]),
  bitrate_kbps: z.number(),
  minimum_silence_ms: z.number(),
  noise_db: z.number(),
  padding_ms: z.number(),
});
const responseSchema = z.object({
  data: z.object({ processing_options: optionsSchema }),
});

export function AudioSplitOrganizationSettings({
  organizationId,
}: {
  organizationId: number;
}) {
  const client = useQueryClient();
  const path = `/api/v1/system_admin/organizations/${organizationId}/ai_audio_settings`;
  const key = ["system-admin", "audio-split", organizationId];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => responseSchema.parse(await apiRequest(path)).data,
  });
  const save = useMutation({
    mutationFn: async (options: z.infer<typeof optionsSchema>) =>
      responseSchema.parse(
        await apiRequest(path, {
          method: "PATCH",
          body: { processing_options: options },
        }),
      ).data,
    onSuccess: (settings) => client.setQueryData(key, settings),
  });

  return (
    <section className="system-admin-panel" aria-labelledby="split-settings-title">
      <h3 id="split-settings-title">音声分割</h3>
      <QueryState query={query}>
        {({ processing_options: settings }) => (
          <form
            key={JSON.stringify(settings)}
            className="form-stack admin-form"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              save.mutate({
                enabled: data.has("enabled"),
                detection:
                  data.get("detection") === "browser_vad" ? "browser_vad" : "silence",
                bitrate_kbps: Number(data.get("bitrate_kbps")),
                minimum_silence_ms: Number(data.get("minimum_silence_ms")),
                noise_db: Number(data.get("noise_db")),
                padding_ms: Number(data.get("padding_ms")),
              });
            }}
          >
            <label className="field">
              <span>音声分割を利用可能にする</span>
              <input type="checkbox" name="enabled" defaultChecked={settings.enabled} />
            </label>
            <label className="field">
              <span>発話区間の検出方法</span>
              <select name="detection" defaultValue={settings.detection}>
                <option value="silence">サーバーで無音を検出</option>
                <option value="browser_vad">ブラウザーで検出</option>
              </select>
            </label>
            <label className="field">
              <span>MP3ビットレート（kbps）</span>
              <select name="bitrate_kbps" defaultValue={settings.bitrate_kbps}>
                {[64, 96, 128, 192].map((bitrate) => (
                  <option key={bitrate} value={bitrate}>
                    {bitrate}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>無音とみなす最短時間（ms）</span>
              <input
                type="number"
                name="minimum_silence_ms"
                defaultValue={settings.minimum_silence_ms}
                min={100}
                max={5000}
                required
              />
            </label>
            <label className="field">
              <span>無音のしきい値（dB）</span>
              <input
                type="number"
                name="noise_db"
                defaultValue={settings.noise_db}
                min={-80}
                max={-10}
                required
              />
            </label>
            <label className="field">
              <span>発話区間の前後に追加する時間（ms）</span>
              <input
                type="number"
                name="padding_ms"
                defaultValue={settings.padding_ms}
                min={0}
                max={1000}
                required
              />
            </label>
            <Button type="submit" loading={save.isPending}>
              音声分割設定を保存
            </Button>
            {save.isSuccess ? <p role="status">音声分割設定を保存しました。</p> : null}
            {save.isError ? <p role="alert">{save.error.message}</p> : null}
          </form>
        )}
      </QueryState>
    </section>
  );
}
