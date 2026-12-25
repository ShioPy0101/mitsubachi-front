import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { z } from "zod";
import { QueryState } from "../components/ManagementScaffold";
import { apiRequest } from "../api/client";
import { errorMessage } from "../api/errors";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { adminKeys } from "../systemManagement/api";
import {
  assignPolicy,
  detectionMethods,
  entryPoints,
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
    // 古い API は返さない。上限と同じ名前・同じ数え方の、今の期間（UTC の日・月）の実績。
    usage: z.partialRecord(z.enum(limitNames), z.number()).nullish(),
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
    ["新しい処理を始められる画面", entryPoints(policy)],
    ["文字起こし方式", transcriptionMethods[policy.transcription_method]],
    ["区間の検出方式", detectionMethods[policy.audio_split_settings.detection]],
    ["MP3ビットレート", `${policy.audio_split_settings.bitrate_kbps} kbps`],
    ...(policy.audio_split_settings.detection === "silence"
      ? ([
          ["無音閾値", `${policy.audio_split_settings.noise_db} dB`],
          ["最小無音時間", `${policy.audio_split_settings.minimum_silence_ms} ms`],
          ["各区間の余白", `${policy.audio_split_settings.padding_ms} ms`],
        ] as [string, React.ReactNode][])
      : []),
    ["クラウド補正・自動命名", policy.cloud_correction ? "使う" : "使わない"],
    ["固有名詞補正", policy.proper_noun_correction ? "使う" : "使わない"],
    ...(policy.auto_tagging === undefined
      ? []
      : ([["自動タグ付与", policy.auto_tagging ? "使う" : "使わない"]] as [
          string,
          React.ReactNode,
        ][])),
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
// 音声処理を含む全設定はポリシーで管理し、ここでは所属ポリシーだけを変える。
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
  return (
    <section
      className="settings-section"
      aria-labelledby="audio-organization-settings-title"
    >
      <h3 id="audio-organization-settings-title">AI素材整理</h3>
      <QueryState query={query}>
        {({ ai_usage_policy: policy, usage }) => (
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
          </div>
        )}
      </QueryState>
    </section>
  );
}
