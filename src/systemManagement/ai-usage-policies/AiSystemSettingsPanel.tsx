import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import { Button } from "../../components/Button";
import { formatAudioBytes, formatAudioDuration } from "../../aiMaterials/audioLimits";
import { errorMessage } from "../components/AdminScaffold";
import { policyKeys } from "./api";

export const systemSettingsPath = "/api/v1/system_admin/ai_system_settings";
const systemSettingsKey = [...policyKeys.all, "system-settings"] as const;
const megabyte = 1024 * 1024;

const schema = z.object({
  data: z.object({
    max_source_bytes: z.number().int(),
    lock_version: z.number().int(),
  }),
  ranges: z.object({
    max_source_bytes: z.object({
      minimum: z.number().int(),
      maximum: z.number().int(),
    }),
  }),
  fixed: z.object({
    max_sources: z.number().int(),
    max_source_duration_ms: z.number().int(),
    max_segments: z.number().int(),
  }),
});
type SystemSettings = z.infer<typeof schema>;

async function fetchSystemSettings() {
  return schema.parse(await apiRequest(systemSettingsPath));
}

function SettingsForm({ settings }: { settings: SystemSettings }) {
  const client = useQueryClient();
  const [megabytes, setMegabytes] = useState(
    String(settings.data.max_source_bytes / megabyte),
  );
  const range = settings.ranges.max_source_bytes;
  const save = useMutation({
    mutationFn: () =>
      apiRequest(systemSettingsPath, {
        method: "PATCH",
        body: {
          max_source_bytes: Math.round(Number(megabytes) * megabyte),
          lock_version: settings.data.lock_version,
        },
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: systemSettingsKey }),
  });
  return (
    <form
      className="form-stack admin-form"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label className="field">
        <span>元音声の最大サイズ（MB）</span>
        <input
          type="number"
          required
          min={range.minimum / megabyte}
          max={range.maximum / megabyte}
          step={1}
          value={megabytes}
          onChange={(event) => setMegabytes(event.target.value)}
        />
        <small>
          すべての組織に適用します（{formatAudioBytes(range.minimum)}〜
          {formatAudioBytes(range.maximum)}）。変更は次の操作から使われます。
        </small>
      </label>
      <dl className="detail-list">
        <dt>1回に選べる音声</dt>
        <dd>{settings.fixed.max_sources}件</dd>
        <dt>元音声の最大の長さ</dt>
        <dd>{formatAudioDuration(settings.fixed.max_source_duration_ms)}</dd>
        <dt>1つの元音声から作る素材</dt>
        <dd>{settings.fixed.max_segments}件まで</dd>
      </dl>
      <div className="settings-actions">
        <Button type="submit" disabled={save.isPending}>
          共通設定を保存
        </Button>
      </div>
      {save.isSuccess && <p role="status">保存しました。</p>}
      {save.isError && <p role="alert">{errorMessage(save.error)}</p>}
    </form>
  );
}

// AI素材整理のシステム共通設定。組織ごとではなく、全組織に同じ値を使う。
export function AiSystemSettingsPanel() {
  const query = useQuery({ queryKey: systemSettingsKey, queryFn: fetchSystemSettings });
  return (
    <section className="settings-section" aria-labelledby="ai-system-settings-title">
      <h3 id="ai-system-settings-title">共通設定</h3>
      {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
      {query.data && (
        <SettingsForm key={`${query.data.data.lock_version}`} settings={query.data} />
      )}
    </section>
  );
}
