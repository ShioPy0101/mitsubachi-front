import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { z } from "zod";
import { QueryState } from "../components/ManagementScaffold";
import { apiRequest } from "../api/client";
import { errorMessage } from "../api/errors";
import { Button } from "../components/Button";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { adminKeys } from "../systemManagement/api";
import {
  assignPolicy,
  fetchPolicies,
  formatLimit,
  limitFields,
  limitNames,
  policyKeys,
  policySchema,
  transcriptionMethods,
  type LimitName,
  type Policy,
} from "../systemManagement/ai-usage-policies/api";
import { invalidateAudioPreferences } from "./audioPreferences";

const reply = z.object({
  data: z.object({
    ai_usage_policy: policySchema,
    processing_options: z.object({
      detection: z.enum(["silence", "browser_vad"]),
      bitrate_kbps: z.number(),
      minimum_silence_ms: z.number(),
      noise_db: z.number(),
      padding_ms: z.number(),
    }),
    // 古い API は返さない。上限と同じ名前・同じ数え方の、今の期間（UTC の日・月）の実績。
    usage: z.record(z.enum(limitNames), z.number()).nullish(),
  }),
});
type Usage = Partial<Record<LimitName, number>>;

// 実績は上限と同じ単位で示し、上限があるときは「実績 / 上限」にする。
function usageText(policy: Policy, usage: Usage) {
  return limitNames
    .filter((name) => usage[name] !== undefined)
    .map((name) => {
      // 秒の上限と並べるので、実績も秒単位に切り上げて示す（使った分が0と表示されないように）。
      const scale = limitFields[name].scale;
      const used = formatLimit(name, Math.ceil((usage[name] ?? 0) / scale) * scale);
      const limit = policy.usage_limits_enabled ? policy.limits[name] : null;
      return `${limitFields[name].label}: ${limit === null ? used : `${used} / ${formatLimit(name, limit)}`}`;
    })
    .join("、");
}

function effectiveRows(
  policy: Policy,
  usage?: Usage | null,
): [string, React.ReactNode][] {
  const rows: [string, React.ReactNode][] = [
    ["AI利用ポリシー", <Link to="/system-admin/ai-usage-policies">{policy.name}</Link>],
    ["AI素材整理", policy.ai_enabled ? "許可" : "利用不可"],
  ];
  const used: [string, React.ReactNode][] = usage
    ? [["今期間の利用実績（UTC）", usageText(policy, usage)]]
    : [];
  if (!policy.ai_enabled) return [...rows, ...used];
  return [
    ...rows,
    ["文字起こし方式", transcriptionMethods[policy.transcription_method]],
    ["クラウド補正・自動命名", policy.cloud_correction ? "使う" : "使わない"],
    [
      "利用量制限",
      policy.usage_limits_enabled
        ? limitNames
            .map(
              (name) =>
                `${limitFields[name].label}: ${formatLimit(name, policy.limits[name])}`,
            )
            .join("、")
        : "無制限",
    ],
    ...used,
  ];
}

// 組織詳細では、適用中のポリシーと実際に効いている値を示す。
// 利用許可・文字起こし方式・利用量の上限はポリシーで管理し、ここで変えられるのは所属と音声処理の調整値だけ。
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
  const policies = useQuery({ queryKey: policyKeys.all, queryFn: fetchPolicies });
  const [nextPolicy, setNextPolicy] = useState<number | null>(null);
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: key });
    await client.invalidateQueries({ queryKey: policyKeys.all });
    await invalidateAudioPreferences(client, organizationId);
  };
  const assign = useMutation({
    mutationFn: (policyId: number) => assignPolicy([organizationId], policyId),
    onSuccess: async () => {
      setNextPolicy(null);
      await refresh();
    },
  });
  const save = useMutation({
    mutationFn: async (body: object) =>
      reply.parse(await apiRequest(path, { method: "PATCH", body })).data,
    onSuccess: async (data) => {
      client.setQueryData(key, data);
      await invalidateAudioPreferences(client, organizationId);
    },
  });
  return (
    <section
      className="settings-section"
      aria-labelledby="audio-organization-settings-title"
    >
      <h3 id="audio-organization-settings-title">AI素材整理</h3>
      <QueryState query={query}>
        {({ ai_usage_policy: policy, processing_options: options, usage }) => (
          <div className="form-stack">
            <dl className="detail-list">
              {effectiveRows(policy, usage).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {policies.data && (
              <label className="field">
                <span>所属するAI利用ポリシー</span>
                <select
                  value={policy.id}
                  onChange={(event) => setNextPolicy(Number(event.target.value))}
                >
                  {policies.data.data.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {assign.isError && <p role="alert">{errorMessage(assign.error)}</p>}
            <ConfirmDialog
              open={nextPolicy !== null}
              title="AI利用ポリシーの変更"
              message={`この組織を「${
                policies.data?.data.find((option) => option.id === nextPolicy)?.name ??
                ""
              }」に移しますか？処理中のジョブは作成時の方式のまま進みます。`}
              confirmLabel="移す"
              loading={assign.isPending}
              onConfirm={() => nextPolicy !== null && assign.mutate(nextPolicy)}
              onClose={() => setNextPolicy(null)}
            />
            <form
              className="form-stack admin-form"
              key={JSON.stringify(options)}
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                save.mutate({
                  processing_options: {
                    detection: data.get("detection"),
                    bitrate_kbps: Number(data.get("bitrate_kbps")),
                    minimum_silence_ms: Number(data.get("minimum_silence_ms")),
                    noise_db: Number(data.get("noise_db")),
                    padding_ms: Number(data.get("padding_ms")),
                  },
                });
              }}
            >
              <details className="settings-details">
                <summary>音声分割の調整（この組織だけ）</summary>
                <div className="form-grid">
                  <label className="field">
                    <span>区間の検出方式</span>
                    <select name="detection" defaultValue={options.detection}>
                      <option value="silence">FFmpeg 無音検出</option>
                      <option value="browser_vad">
                        ブラウザ発話検出（Silero VAD）
                      </option>
                    </select>
                  </label>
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
                </div>
                <div className="settings-actions">
                  <Button type="submit" loading={save.isPending}>
                    音声分割の設定を保存
                  </Button>
                </div>
              </details>
              {save.isSuccess && (
                <p className="field-hint" role="status">
                  音声分割の設定を保存しました。
                </p>
              )}
              {save.isError && <p role="alert">{errorMessage(save.error)}</p>}
            </form>
          </div>
        )}
      </QueryState>
    </section>
  );
}
