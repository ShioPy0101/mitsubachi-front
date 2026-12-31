import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { apiRequest } from "../../api/client";
import { Button } from "../../components/Button";
import { formatAudioBytes, limitsSchema } from "../../aiMaterials/audioLimits";
import { invalidateAllAudioPreferences } from "../../aiMaterials/audioPreferences";
import { errorMessage } from "../components/AdminScaffold";
import { policyKeys } from "./api";

export const systemSettingsPath = "/api/v1/system_admin/ai_system_settings";
const systemSettingsKey = [...policyKeys.all, "system-settings"] as const;
const megabyte = 1024 * 1024;

const hour = 60 * 60 * 1000;
const numericRange = z.object({ minimum: z.number().int(), maximum: z.number().int() });
const schema = z.object({
  data: limitsSchema.extend({
    lock_version: z.number().int(),
    compression_enabled: z.boolean(),
    compression_threshold_db: z.number().int(),
    audio_speed: z.number(),
    // この設定を持たない Rails では返らない。ほかの設定は変えられるように、無いときは項目を出さない。
    maximum_pause_ms: z.number().int().optional(),
  }),
  ranges: z.object({
    max_source_bytes: numericRange,
    max_sources: numericRange,
    max_source_duration_ms: numericRange,
    max_segments: numericRange,
    compression_threshold_db: numericRange,
    audio_speed: numericRange,
    maximum_pause_ms: numericRange.optional(),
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
  const [sources, setSources] = useState(String(settings.data.max_sources));
  const [hours, setHours] = useState(
    String(settings.data.max_source_duration_ms / hour),
  );
  const [segments, setSegments] = useState(String(settings.data.max_segments));
  const [compressionEnabled, setCompressionEnabled] = useState(
    settings.data.compression_enabled,
  );
  const [compressionThreshold, setCompressionThreshold] = useState(
    String(settings.data.compression_threshold_db),
  );
  const [audioSpeed, setAudioSpeed] = useState(String(settings.data.audio_speed));
  const [maximumPause, setMaximumPause] = useState(
    String(settings.data.maximum_pause_ms ?? ""),
  );
  const pauseRange = settings.ranges.maximum_pause_ms;
  const range = settings.ranges.max_source_bytes;
  const save = useMutation({
    mutationFn: () =>
      apiRequest(systemSettingsPath, {
        method: "PATCH",
        body: {
          max_source_bytes: Math.round(Number(megabytes) * megabyte),
          max_sources: Number(sources),
          max_source_duration_ms: Math.round(Number(hours) * hour),
          max_segments: Number(segments),
          compression_enabled: compressionEnabled,
          compression_threshold_db: Number(compressionThreshold),
          audio_speed: Number(audioSpeed),
          ...(pauseRange && { maximum_pause_ms: Number(maximumPause) }),
          lock_version: settings.data.lock_version,
        },
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: systemSettingsKey }),
        invalidateAllAudioPreferences(client),
      ]);
    },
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
      <label className="field">
        <span>1回に選べる音声（件）</span>
        <input
          type="number"
          required
          step={1}
          min={settings.ranges.max_sources.minimum}
          max={settings.ranges.max_sources.maximum}
          value={sources}
          onChange={(event) => setSources(event.target.value)}
        />
      </label>
      <label className="field">
        <span>元音声の最大の長さ（時間）</span>
        <input
          type="number"
          required
          step="any"
          min={settings.ranges.max_source_duration_ms.minimum / hour}
          max={settings.ranges.max_source_duration_ms.maximum / hour}
          value={hours}
          onChange={(event) => setHours(event.target.value)}
        />
      </label>
      <label className="field">
        <span>1つの元音声から作る素材の上限（件）</span>
        <input
          type="number"
          required
          step={1}
          min={settings.ranges.max_segments.minimum}
          max={settings.ranges.max_segments.maximum}
          value={segments}
          onChange={(event) => setSegments(event.target.value)}
        />
      </label>
      <label className="field">
        <span>AI認識用音声圧縮</span>
        <select
          value={compressionEnabled ? "enabled" : "disabled"}
          onChange={(event) => setCompressionEnabled(event.target.value === "enabled")}
        >
          <option value="enabled">有効</option>
          <option value="disabled">無効</option>
        </select>
      </label>
      <label className="field">
        <span>音声圧縮しきい値（dB）</span>
        <input
          type="number"
          required
          step={1}
          min={settings.ranges.compression_threshold_db.minimum}
          max={settings.ranges.compression_threshold_db.maximum}
          value={compressionThreshold}
          onChange={(event) => setCompressionThreshold(event.target.value)}
        />
        <small>
          発話レベルからの差。無効時は追加の間・定常区間の圧縮を行いません。
        </small>
      </label>
      <label className="field">
        <span>AI送信時の音声速度（倍）</span>
        <input
          type="number"
          required
          step={0.01}
          min={settings.ranges.audio_speed.minimum}
          max={settings.ranges.audio_speed.maximum}
          value={audioSpeed}
          onChange={(event) => setAudioSpeed(event.target.value)}
        />
      </label>
      {pauseRange && (
        <label className="field">
          <span>AI送信時の無音の上限（ミリ秒）</span>
          <input
            type="number"
            required
            step={1}
            min={pauseRange.minimum}
            max={pauseRange.maximum}
            value={maximumPause}
            onChange={(event) => setMaximumPause(event.target.value)}
          />
          <small>
            まとめて送る文字起こしで、発話の間に残す無音の長さです。元の間隔がこれより短ければ、そのまま残します。
            長くすると送る音声が増えます。変更は次に始める処理から使われます。
          </small>
        </label>
      )}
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
