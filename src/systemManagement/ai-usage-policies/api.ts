import { z } from "zod";
import { apiRequest } from "../../api/client";
import { adminKeys } from "../api";

export const policiesPath = "/api/v1/system_admin/ai_usage_policies";
export const policyKeys = {
  all: [...adminKeys.all, "ai-usage-policies"] as const,
};

export const transcriptionMethods = {
  browser: "ブラウザ",
  whisper: "Whisper（Workers AI）",
  gemini: "Gemini",
  none: "なし（分割のみ）",
} as const;
export type TranscriptionMethod = keyof typeof transcriptionMethods;

// 補正・要約は素材の数で数える（まとめて送っても素材ごとに1）。
export const limitFields = {
  cloud_audio_daily_ms: {
    label: "クラウド文字起こし 日次（秒）",
    scale: 1000,
    kind: "transcription",
  },
  cloud_audio_monthly_ms: {
    label: "クラウド文字起こし 月次（秒）",
    scale: 1000,
    kind: "transcription",
  },
  summary_daily_requests: {
    label: "クラウド補正・要約 日次（素材数）",
    scale: 1,
    kind: "correction",
  },
  summary_monthly_requests: {
    label: "クラウド補正・要約 月次（素材数）",
    scale: 1,
    kind: "correction",
  },
  // 1回の操作で始めた一括処理を1と数える。素材の数や再試行は影響しない。
  batch_daily_submission_limit: {
    label: "一括処理の実行回数 日次（回）",
    scale: 1,
    kind: "batch",
  },
} as const;
export type LimitName = keyof typeof limitFields;
export const limitNames = Object.keys(limitFields) as LimitName[];

const limit = z.number().int().nonnegative().nullable();
const limitsSchema = z.object({
  cloud_audio_daily_ms: limit,
  cloud_audio_monthly_ms: limit,
  summary_daily_requests: limit,
  summary_monthly_requests: limit,
  batch_daily_submission_limit: limit.default(null),
});
export type Limits = z.infer<typeof limitsSchema>;

// 一括処理型の設定。既定値と範囲はサーバーが返す（batch_setting_defaults / batch_setting_ranges）。
export const batchSettingFields = {
  max_sources: { label: "1回に選べる音声の数", scale: 1 },
  request_max_audio_ms: { label: "1リクエストにまとめる音声の長さ（秒）", scale: 1000 },
  request_max_recordings: { label: "1リクエストにまとめる録音の数", scale: 1 },
  preparation_timeout_ms: {
    label: "進展のない素材を待つ時間（分）",
    scale: 60_000,
  },
} as const;
export type BatchSettingName = keyof typeof batchSettingFields;
export const batchSettingNames = Object.keys(batchSettingFields) as BatchSettingName[];
const batchSettingsSchema = z.object({
  max_sources: z.number(),
  request_max_audio_ms: z.number(),
  request_max_recordings: z.number(),
  preparation_timeout_ms: z.number(),
});
export type BatchSettings = z.infer<typeof batchSettingsSchema>;

export const detectionMethods = {
  silence: "FFmpeg 無音検出",
  browser_vad: "ブラウザ発話検出（Silero VAD）",
} as const;

const audioSplitSettingsSchema = z.object({
  detection: z.enum(["silence", "browser_vad"]),
  bitrate_kbps: z.number(),
  minimum_silence_ms: z.number(),
  noise_db: z.number(),
  padding_ms: z.number(),
});
export type AudioSplitSettings = z.infer<typeof audioSplitSettingsSchema>;
export const defaultAudioSplitSettings: AudioSplitSettings = {
  detection: "silence",
  bitrate_kbps: 96,
  minimum_silence_ms: 500,
  noise_db: -35,
  padding_ms: 150,
};

export const policySchema = z.object({
  id: z.number(),
  name: z.string(),
  ai_enabled: z.boolean(),
  // 入口の項目を返さない（更新前の）API は、ドライブ統合型だけが使える。
  drive_processing_enabled: z.boolean().default(true),
  batch_processing_enabled: z.boolean().default(false),
  transcription_method: z.enum(["browser", "whisper", "gemini", "none"]),
  cloud_correction: z.boolean(),
  // 項目を返さない（更新前の）API では無効として扱う。
  proper_noun_correction: z.boolean().default(false),
  // 項目が無い（更新前の）API では編集も表示もしない。
  auto_tagging: z.boolean().optional(),
  usage_limits_enabled: z.boolean(),
  limits: limitsSchema,
  batch_settings: batchSettingsSchema.optional(),
  // null は無制限。項目が無い（更新前の）API では編集も表示もしない。
  storage_limit_bytes: z.number().nullable().optional(),
  force_mp3_uploads: z.boolean().optional(),
  audio_split_settings: audioSplitSettingsSchema,
  default_policy: z.boolean(),
  lock_version: z.number(),
  organization_count: z.number().optional(),
});
export type Policy = z.infer<typeof policySchema>;

const listSchema = z.object({
  data: z.array(policySchema),
  organizations: z.array(
    z.object({
      id: z.number(),
      name: z.string().nullable(),
      ai_usage_policy_id: z.number(),
    }),
  ),
  maximums: z.record(z.string(), z.number()),
  batch_setting_defaults: batchSettingsSchema.optional(),
  batch_setting_ranges: z
    .record(z.string(), z.object({ minimum: z.number(), maximum: z.number() }))
    .default({}),
});
export type PolicyList = z.infer<typeof listSchema>;

export async function fetchPolicies() {
  return listSchema.parse(await apiRequest(policiesPath));
}

export async function assignPolicy(organizationIds: number[], policyId: number) {
  return apiRequest(`${policiesPath}/assignments`, {
    method: "PATCH",
    body: { organization_ids: organizationIds, ai_usage_policy_id: policyId },
  });
}

// 一覧の要約に使う短い説明。
export function entryPoints(policy: Policy) {
  const names = [
    policy.drive_processing_enabled && "ドライブ統合型",
    policy.batch_processing_enabled && "一括処理型",
  ].filter(Boolean);
  return names.length ? names.join("・") : "なし";
}

export function policySummary(policy: Policy) {
  if (!policy.ai_enabled) return "AI利用不可";
  const parts = [entryPoints(policy)];
  parts.push(`文字起こし: ${transcriptionMethods[policy.transcription_method]}`);
  parts.push(policy.cloud_correction ? "クラウド補正あり" : "クラウド補正なし");
  if (policy.cloud_correction && policy.proper_noun_correction)
    parts.push(
      policy.auto_tagging ? "固有名詞補正・自動タグ付与あり" : "固有名詞補正あり",
    );
  parts.push(policy.usage_limits_enabled ? "利用量制限あり" : "無制限");
  return parts.join(" / ");
}

export function formatLimit(name: LimitName, value: number | null) {
  if (value === null) return "上限なし";
  return (value / limitFields[name].scale).toLocaleString();
}
