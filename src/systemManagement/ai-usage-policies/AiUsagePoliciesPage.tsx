import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../../api/client";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Modal } from "../../components/Modal";
import { AdminFrame, QueryState, errorMessage } from "../components/AdminScaffold";
import { invalidateAllAudioPreferences } from "../../aiMaterials/audioPreferences";
import {
  bytesToGigabytes,
  formatStorageLimit,
  gigabytesToBytes,
} from "../../storage/storageUnits";
import { AiSystemSettingsPanel } from "./AiSystemSettingsPanel";
import {
  assignPolicy,
  batchSettingFields,
  batchSettingNames,
  defaultAudioSplitSettings,
  detectionMethods,
  fetchPolicies,
  formatLimit,
  limitFields,
  limitNames,
  policiesPath,
  policyKeys,
  policySummary,
  transcriptionMethods,
  type AudioSplitSettings,
  type BatchSettingName,
  type BatchSettings,
  type Limits,
  type Policy,
  type PolicyList,
  type TranscriptionMethod,
} from "./api";

type Draft = {
  name: string;
  ai_enabled: boolean;
  drive_processing_enabled: boolean;
  batch_processing_enabled: boolean;
  batch_settings?: Record<BatchSettingName, string>;
  transcription_method: TranscriptionMethod;
  cloud_correction: boolean;
  proper_noun_correction: boolean;
  auto_tagging: boolean;
  usage_limits_enabled: boolean;
  limits: Record<keyof Limits, string>;
  storage_unlimited: boolean;
  storage_gigabytes: string;
  force_mp3_uploads: boolean;
  audio_split_settings: {
    detection: AudioSplitSettings["detection"];
    bitrate_kbps: string;
    noise_db: string;
    minimum_silence_ms: string;
    padding_ms: string;
  };
};

const emptyLimits = Object.fromEntries(
  limitNames.map((name) => [name, ""]),
) as Draft["limits"];

function splitDraft(settings: AudioSplitSettings): Draft["audio_split_settings"] {
  return {
    detection: settings.detection,
    bitrate_kbps: String(settings.bitrate_kbps),
    noise_db: String(settings.noise_db),
    minimum_silence_ms: String(settings.minimum_silence_ms),
    padding_ms: String(settings.padding_ms),
  };
}

// 設定を返さない API では編集しない（送ると不明な項目として拒まれる）。
function batchDraft(settings?: BatchSettings): Draft["batch_settings"] {
  if (!settings) return undefined;
  return Object.fromEntries(
    batchSettingNames.map((name) => [
      name,
      String(settings[name] / batchSettingFields[name].scale),
    ]),
  ) as Draft["batch_settings"];
}

function draftFrom(policy?: Policy, defaults?: BatchSettings): Draft {
  if (!policy) {
    return {
      name: "",
      ai_enabled: true,
      drive_processing_enabled: true,
      batch_processing_enabled: false,
      batch_settings: batchDraft(defaults),
      transcription_method: "browser",
      cloud_correction: true,
      proper_noun_correction: false,
      auto_tagging: false,
      usage_limits_enabled: false,
      limits: emptyLimits,
      storage_unlimited: true,
      storage_gigabytes: "",
      force_mp3_uploads: false,
      audio_split_settings: splitDraft(defaultAudioSplitSettings),
    };
  }
  return {
    name: policy.name,
    ai_enabled: policy.ai_enabled,
    drive_processing_enabled: policy.drive_processing_enabled,
    batch_processing_enabled: policy.batch_processing_enabled,
    batch_settings: batchDraft(policy.batch_settings),
    transcription_method: policy.transcription_method,
    cloud_correction: policy.cloud_correction,
    proper_noun_correction: policy.proper_noun_correction,
    auto_tagging: policy.auto_tagging ?? false,
    usage_limits_enabled: policy.usage_limits_enabled,
    force_mp3_uploads: policy.force_mp3_uploads ?? false,
    storage_unlimited: policy.storage_limit_bytes == null,
    storage_gigabytes:
      policy.storage_limit_bytes == null
        ? ""
        : String(bytesToGigabytes(policy.storage_limit_bytes)),
    audio_split_settings: splitDraft(policy.audio_split_settings),
    limits: Object.fromEntries(
      limitNames.map((name) => {
        const value = policy.limits[name];
        return [name, value === null ? "" : String(value / limitFields[name].scale)];
      }),
    ) as Draft["limits"],
  };
}

function PolicyForm({
  policy,
  list,
  onDone,
}: {
  policy?: Policy;
  list: PolicyList;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const { maximums } = list;
  const [draft, setDraft] = useState(() =>
    draftFrom(policy, list.batch_setting_defaults),
  );
  const batchSettings = draft.batch_settings;
  const maximumStorage = maximums.storage_limit_bytes;
  // 項目を返さない（更新前の）API には、表示も送信もしない。標準のポリシーが必ず1つあるので、一覧から分かる。
  const supportsMp3Policy = list.data.some(
    ({ force_mp3_uploads }) => force_mp3_uploads !== undefined,
  );
  const taggable = list.data.some(({ auto_tagging }) => auto_tagging !== undefined);
  const [confirming, setConfirming] = useState(false);
  const shownLimits = limitNames.filter(
    (name) => batchSettings || limitFields[name].kind !== "batch",
  );
  const save = useMutation({
    mutationFn: async () => {
      const correction =
        draft.transcription_method !== "none" && draft.cloud_correction;
      const body = {
        name: draft.name,
        ai_enabled: draft.ai_enabled,
        ...(batchSettings && {
          drive_processing_enabled: draft.drive_processing_enabled,
          batch_processing_enabled: draft.batch_processing_enabled,
          batch_settings: Object.fromEntries(
            batchSettingNames.map((name) => [
              name,
              Math.round(Number(batchSettings[name]) * batchSettingFields[name].scale),
            ]),
          ),
        }),
        ...(maximumStorage !== undefined && {
          storage_limit_bytes: draft.storage_unlimited
            ? null
            : gigabytesToBytes(Number(draft.storage_gigabytes)),
        }),
        ...(supportsMp3Policy && { force_mp3_uploads: draft.force_mp3_uploads }),
        transcription_method: draft.transcription_method,
        cloud_correction: correction,
        proper_noun_correction: correction && draft.proper_noun_correction,
        ...(taggable && {
          auto_tagging:
            correction && draft.proper_noun_correction && draft.auto_tagging,
        }),
        usage_limits_enabled: draft.usage_limits_enabled,
        audio_split_settings: {
          detection: draft.audio_split_settings.detection,
          bitrate_kbps: Number(draft.audio_split_settings.bitrate_kbps),
          noise_db: Number(draft.audio_split_settings.noise_db),
          minimum_silence_ms: Number(draft.audio_split_settings.minimum_silence_ms),
          padding_ms: Number(draft.audio_split_settings.padding_ms),
        },
        // 使わない項目の上限も値は保持する（方式を戻したときに再び使う）。
        limits: Object.fromEntries(
          shownLimits.map((name) => {
            const raw = draft.limits[name].trim();
            return [
              name,
              raw === "" ? null : Math.round(Number(raw) * limitFields[name].scale),
            ];
          }),
        ),
      };
      return policy
        ? apiRequest(`${policiesPath}/${policy.id}`, {
            method: "PATCH",
            body: { ...body, lock_version: policy.lock_version },
          })
        : apiRequest(policiesPath, { method: "POST", body });
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: policyKeys.all });
      await client.invalidateQueries({
        queryKey: ["system-management", "organizations"],
      });
      await client.invalidateQueries({ queryKey: ["organization-upload-policy"] });
      await invalidateAllAudioPreferences(client);
      onDone();
    },
  });
  const used = (kind: "transcription" | "correction" | "batch") =>
    draft.ai_enabled &&
    (kind === "batch"
      ? draft.batch_processing_enabled
      : kind === "transcription"
        ? draft.transcription_method === "whisper" ||
          draft.transcription_method === "gemini"
        : draft.transcription_method !== "none" && draft.cloud_correction);
  const affected = policy?.organization_count ?? 0;

  return (
    <form
      className="form-stack admin-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (policy && affected > 0) setConfirming(true);
        else save.mutate();
      }}
    >
      <label className="field">
        <span>名前</span>
        <input
          required
          maxLength={100}
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
      </label>
      {maximumStorage !== undefined && (
        <fieldset className="form-group">
          <legend>保存容量</legend>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={draft.storage_unlimited}
              onChange={(event) =>
                setDraft({ ...draft, storage_unlimited: event.target.checked })
              }
            />
            <span>保存容量を無制限にする</span>
          </label>
          <label className="field">
            <span>保存容量の上限（GB）</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={bytesToGigabytes(maximumStorage)}
              step="any"
              required={!draft.storage_unlimited}
              disabled={draft.storage_unlimited}
              value={draft.storage_gigabytes}
              onChange={(event) =>
                setDraft({ ...draft, storage_gigabytes: event.target.value })
              }
            />
          </label>
          <p className="field-hint">
            所属する組織それぞれに適用します。1 GB
            は10億バイトで、ゴミ箱のファイルも含みます。0
            は保存できません。AI素材整理の許可や利用量制限とは関係なく効きます。使用量が上限を超えている組織のファイルは削除されず、新しい保存だけができなくなります。
          </p>
        </fieldset>
      )}
      {supportsMp3Policy && (
        <fieldset className="form-group">
          <legend>アップロード時の音声形式</legend>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={draft.force_mp3_uploads}
              onChange={(event) =>
                setDraft({ ...draft, force_mp3_uploads: event.target.checked })
              }
            />
            <span>MP3への変換を強制する</span>
          </label>
          <p className="field-hint">
            WAV・FLACをブラウザでMP3（最大192kbps）へ変換してから保存します。音質が変わります。既存のファイル・MP3・音声以外は変換しません。3チャンネル以上の音声はアップロードできません。Safariなど、FLACを変換できないブラウザからはFLACをアップロードできません。
          </p>
        </fieldset>
      )}
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={draft.ai_enabled}
          onChange={(event) => setDraft({ ...draft, ai_enabled: event.target.checked })}
        />
        <span>AI素材整理を許可する</span>
      </label>
      {batchSettings && (
        <>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={draft.drive_processing_enabled}
              disabled={!draft.ai_enabled}
              onChange={(event) =>
                setDraft({ ...draft, drive_processing_enabled: event.target.checked })
              }
            />
            <span>ドライブ統合型のAI素材整理を許可する</span>
          </label>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={draft.batch_processing_enabled}
              disabled={!draft.ai_enabled}
              onChange={(event) =>
                setDraft({ ...draft, batch_processing_enabled: event.target.checked })
              }
            />
            <span>一括処理型のAI素材整理を許可する</span>
          </label>
          <p className="field-hint">
            どちらも無効にすると新しい処理は始められませんが、過去の結果の閲覧と編集はできます。
          </p>
        </>
      )}
      <label className="field">
        <span>文字起こし方式</span>
        <select
          value={draft.transcription_method}
          disabled={!draft.ai_enabled}
          onChange={(event) =>
            setDraft({
              ...draft,
              transcription_method: event.target.value as TranscriptionMethod,
            })
          }
        >
          {(Object.keys(transcriptionMethods) as TranscriptionMethod[]).map(
            (method) => (
              <option key={method} value={method}>
                {transcriptionMethods[method]}
              </option>
            ),
          )}
        </select>
      </label>
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={draft.transcription_method !== "none" && draft.cloud_correction}
          disabled={!draft.ai_enabled || draft.transcription_method === "none"}
          onChange={(event) =>
            setDraft({ ...draft, cloud_correction: event.target.checked })
          }
        />
        <span>クラウドで文字起こしを補正し、分割済みMP3を自動命名する</span>
      </label>
      <label className="checkbox-field">
        <input
          type="checkbox"
          checked={
            draft.transcription_method !== "none" &&
            draft.cloud_correction &&
            draft.proper_noun_correction
          }
          disabled={
            !draft.ai_enabled ||
            draft.transcription_method === "none" ||
            !draft.cloud_correction
          }
          onChange={(event) =>
            setDraft({ ...draft, proper_noun_correction: event.target.checked })
          }
        />
        <span>
          補正した文章の駅名を、駅名データベースと意思決定モデルで確かめて直す（固有名詞補正）
        </span>
      </label>
      {taggable && (
        <>
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={
                draft.transcription_method !== "none" &&
                draft.cloud_correction &&
                draft.proper_noun_correction &&
                draft.auto_tagging
              }
              disabled={
                !draft.ai_enabled ||
                draft.transcription_method === "none" ||
                !draft.cloud_correction ||
                !draft.proper_noun_correction
              }
              onChange={(event) =>
                setDraft({ ...draft, auto_tagging: event.target.checked })
              }
            />
            <span>素材に合うタグを、意思決定モデルで選んで付ける（自動タグ付与）</span>
          </label>
          <p className="field-hint">
            組織のタグ名を外部のAIに送ります。駅名の補正が不要な録音や駅名のない録音でも、タグの候補があれば選びます。
          </p>
        </>
      )}
      <p className="field-hint">
        固有名詞補正と自動タグ付与の変更は、保存した後に作成した処理から使われます。処理中のジョブは作成時の設定のまま進みます。
      </p>
      <fieldset className="form-group">
        <legend>音声分割の調整</legend>
        <div className="form-grid">
          <label className="field">
            <span>区間の検出方式</span>
            <select
              value={draft.audio_split_settings.detection}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  audio_split_settings: {
                    ...draft.audio_split_settings,
                    detection: event.target.value as AudioSplitSettings["detection"],
                  },
                })
              }
            >
              {Object.entries(detectionMethods).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>MP3ビットレート（kbps）</span>
            <select
              value={draft.audio_split_settings.bitrate_kbps}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  audio_split_settings: {
                    ...draft.audio_split_settings,
                    bitrate_kbps: event.target.value,
                  },
                })
              }
            >
              {[64, 96, 128, 192].map((rate) => (
                <option key={rate}>{rate}</option>
              ))}
            </select>
          </label>
          {(
            [
              ["noise_db", "無音閾値（dB）", -80, -10],
              ["minimum_silence_ms", "最小無音時間（ms）", 100, 5000],
              ["padding_ms", "各区間の余白（ms）", 0, 1000],
            ] as const
          ).map(([field, label, min, max]) => (
            <label className="field" key={field}>
              <span>{label}</span>
              <input
                type="number"
                required
                min={min}
                max={max}
                value={draft.audio_split_settings[field]}
                disabled={draft.audio_split_settings.detection === "browser_vad"}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    audio_split_settings: {
                      ...draft.audio_split_settings,
                      [field]: event.target.value,
                    },
                  })
                }
              />
            </label>
          ))}
        </div>
      </fieldset>
      {batchSettings && (
        <fieldset
          className="form-group"
          disabled={!draft.ai_enabled || !draft.batch_processing_enabled}
        >
          <legend>一括処理の調整</legend>
          <p className="field-hint">
            1回の一括処理の音声は、準備がそろってから、この範囲でなるべく少ないリクエストにまとめて文字起こしします。変更は次に開始した処理から使われます。
          </p>
          <div className="form-grid">
            {batchSettingNames.map((name) => {
              const { label, scale } = batchSettingFields[name];
              const range = list.batch_setting_ranges[name];
              return (
                <label className="field" key={name}>
                  <span>{label}</span>
                  <input
                    type="number"
                    required
                    min={range && Math.ceil(range.minimum / scale)}
                    max={range && range.maximum / scale}
                    value={batchSettings[name]}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        batch_settings: {
                          ...batchSettings,
                          [name]: event.target.value,
                        },
                      })
                    }
                  />
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      <fieldset className="form-group">
        <legend>利用量制限</legend>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={draft.usage_limits_enabled}
            onChange={(event) =>
              setDraft({ ...draft, usage_limits_enabled: event.target.checked })
            }
          />
          <span>利用量制限を有効にする</span>
        </label>
        <p className="field-hint">
          無効にしても上限値は保存されます。空欄の項目は上限なしです。期間はUTCで区切ります（日次は毎日9:00に切り替わります）。
        </p>
        <div className="form-grid">
          {shownLimits.map((name) => (
            <label className="field" key={name}>
              <span>{limitFields[name].label}</span>
              <input
                name={name}
                type="number"
                min={0}
                max={
                  (maximums[name] ?? Number.MAX_SAFE_INTEGER) / limitFields[name].scale
                }
                step={1 / limitFields[name].scale}
                disabled={!draft.usage_limits_enabled || !used(limitFields[name].kind)}
                value={draft.limits[name]}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    limits: { ...draft.limits, [name]: event.target.value },
                  })
                }
              />
            </label>
          ))}
        </div>
      </fieldset>
      <div className="settings-actions">
        <Button type="button" variant="secondary" onClick={onDone}>
          キャンセル
        </Button>
        <Button type="submit" loading={save.isPending}>
          {policy ? "ポリシーを保存" : "ポリシーを追加"}
        </Button>
      </div>
      {save.isError && <p role="alert">{errorMessage(save.error)}</p>}
      <ConfirmDialog
        open={confirming}
        title="ポリシーの変更"
        message={`この変更は所属する ${affected} 組織にすぐ反映されます。保存しますか？`}
        confirmLabel="保存"
        loading={save.isPending}
        onConfirm={() => {
          setConfirming(false);
          save.mutate();
        }}
        onClose={() => setConfirming(false)}
      />
    </form>
  );
}

function PolicyTable({
  list,
  onEdit,
  onShowOrganizations,
}: {
  list: PolicyList;
  onEdit: (policy: Policy) => void;
  onShowOrganizations: (policy: Policy) => void;
}) {
  const client = useQueryClient();
  const [deleting, setDeleting] = useState<Policy | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: policyKeys.all });
  const makeDefault = useMutation({
    mutationFn: (policy: Policy) =>
      apiRequest(`${policiesPath}/${policy.id}/default`, { method: "POST" }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (policy: Policy) =>
      apiRequest(`${policiesPath}/${policy.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      setDeleting(null);
      await refresh();
    },
  });
  const error = makeDefault.error ?? remove.error;

  return (
    <>
      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col">名前</th>
            <th scope="col">内容</th>
            <th scope="col">上限</th>
            <th scope="col">所属組織</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          {list.data.map((policy) => {
            const count = policy.organization_count ?? 0;
            const deletable = !policy.default_policy && count === 0;
            return (
              <tr key={policy.id}>
                <th scope="row">
                  {policy.name}
                  {policy.default_policy && <div>標準（新しい組織に適用）</div>}
                </th>
                <td>
                  {policySummary(policy)}
                  <div>{detectionMethods[policy.audio_split_settings.detection]}</div>
                </td>
                <td>
                  {policy.storage_limit_bytes !== undefined && (
                    <div>
                      保存容量: {formatStorageLimit(policy.storage_limit_bytes)}
                    </div>
                  )}
                  {policy.force_mp3_uploads && <div>音声: MP3変換を強制</div>}
                  {policy.usage_limits_enabled
                    ? limitNames.map((name) => (
                        <div key={name}>
                          {limitFields[name].label}:{" "}
                          {formatLimit(name, policy.limits[name])}
                        </div>
                      ))
                    : policy.storage_limit_bytes === undefined && "—"}
                </td>
                <td>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onShowOrganizations(policy)}
                  >
                    {count} 組織
                  </button>
                </td>
                <td>
                  <div className="settings-actions">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => onEdit(policy)}
                    >
                      編集
                    </Button>
                    {!policy.default_policy && (
                      <Button
                        type="button"
                        variant="secondary"
                        loading={
                          makeDefault.isPending &&
                          makeDefault.variables?.id === policy.id
                        }
                        onClick={() => makeDefault.mutate(policy)}
                      >
                        標準にする
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="danger"
                      disabled={!deletable}
                      title={
                        deletable
                          ? undefined
                          : policy.default_policy
                            ? "標準ポリシーは削除できません"
                            : "所属する組織があるため削除できません"
                      }
                      onClick={() => setDeleting(policy)}
                    >
                      削除
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {error && <p role="alert">{errorMessage(error)}</p>}
      <ConfirmDialog
        open={deleting !== null}
        title="ポリシーの削除"
        message={`「${deleting?.name ?? ""}」を削除しますか？`}
        confirmLabel="削除"
        danger
        loading={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

function OrganizationAssignments({
  list,
  policyFilter,
  onPolicyFilter,
}: {
  list: PolicyList;
  policyFilter: string;
  onPolicyFilter: (value: string) => void;
}) {
  const client = useQueryClient();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [pending, setPending] = useState<{ ids: number[]; policyId: number } | null>(
    null,
  );
  const [bulkPolicy, setBulkPolicy] = useState("");
  const policies = useMemo(
    () => new Map(list.data.map((policy) => [policy.id, policy])),
    [list],
  );
  const assign = useMutation({
    mutationFn: ({ ids, policyId }: { ids: number[]; policyId: number }) =>
      assignPolicy(ids, policyId),
    onSuccess: async () => {
      setPending(null);
      setSelected([]);
      await client.invalidateQueries({ queryKey: policyKeys.all });
      await client.invalidateQueries({
        queryKey: ["system-management", "organizations"],
      });
    },
  });
  const term = search.trim().toLowerCase();
  const rows = list.organizations.filter(
    (organization) =>
      (policyFilter === "" ||
        String(organization.ai_usage_policy_id) === policyFilter) &&
      (term === "" ||
        String(organization.id) === term ||
        (organization.name ?? "").toLowerCase().includes(term)),
  );
  const target = pending ? policies.get(pending.policyId) : undefined;
  const changesMethod =
    pending?.ids.some((id) => {
      const current = policies.get(
        list.organizations.find((organization) => organization.id === id)
          ?.ai_usage_policy_id ?? 0,
      );
      return (
        current &&
        target &&
        (current.transcription_method !== target.transcription_method ||
          (current.ai_enabled && !target.ai_enabled))
      );
    }) ?? false;

  return (
    <section
      className="settings-section"
      aria-labelledby="ai-policy-organizations-title"
    >
      <h3 id="ai-policy-organizations-title">組織の所属</h3>
      <div className="admin-search admin-filter-grid">
        <label className="field">
          <span>組織名・ID</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <label className="field">
          <span>ポリシー</span>
          <select
            value={policyFilter}
            onChange={(event) => onPolicyFilter(event.target.value)}
          >
            <option value="">すべて</option>
            {list.data.map((policy) => (
              <option key={policy.id} value={policy.id}>
                {policy.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="settings-actions">
        <label className="field">
          <span>選択した {selected.length} 組織の移動先</span>
          <select
            value={bulkPolicy}
            onChange={(event) => setBulkPolicy(event.target.value)}
          >
            <option value="">選択してください</option>
            {list.data.map((policy) => (
              <option key={policy.id} value={policy.id}>
                {policy.name}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          variant="secondary"
          disabled={selected.length === 0 || bulkPolicy === ""}
          onClick={() => setPending({ ids: selected, policyId: Number(bulkPolicy) })}
        >
          選択した組織を移す
        </Button>
      </div>
      <table className="admin-table">
        <thead>
          <tr>
            <th scope="col">
              <input
                type="checkbox"
                aria-label="表示中の組織をすべて選択"
                checked={
                  rows.length > 0 && rows.every((row) => selected.includes(row.id))
                }
                onChange={(event) =>
                  setSelected(event.target.checked ? rows.map((row) => row.id) : [])
                }
              />
            </th>
            <th scope="col">ID</th>
            <th scope="col">組織名</th>
            <th scope="col">AI利用ポリシー</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((organization) => (
            <tr key={organization.id}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`${organization.name ?? organization.id} を選択`}
                  checked={selected.includes(organization.id)}
                  onChange={(event) =>
                    setSelected(
                      event.target.checked
                        ? [...selected, organization.id]
                        : selected.filter((id) => id !== organization.id),
                    )
                  }
                />
              </td>
              <td>{organization.id}</td>
              <th scope="row">
                <Link to={`/system-admin/organizations/${organization.id}`}>
                  {organization.name ?? "(名前なし)"}
                </Link>
              </th>
              <td>
                <select
                  aria-label={`${organization.name ?? organization.id} のAI利用ポリシー`}
                  value={organization.ai_usage_policy_id}
                  onChange={(event) =>
                    setPending({
                      ids: [organization.id],
                      policyId: Number(event.target.value),
                    })
                  }
                >
                  {list.data.map((policy) => (
                    <option key={policy.id} value={policy.id}>
                      {policy.name}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p>条件に一致する組織はありません。</p>}
      {assign.isError && <p role="alert">{errorMessage(assign.error)}</p>}
      <ConfirmDialog
        open={pending !== null}
        title="AI利用ポリシーの変更"
        message={`${pending?.ids.length ?? 0} 組織を「${target?.name ?? ""}」に移しますか？${
          changesMethod
            ? "文字起こし方式または利用許可が変わります。処理中のジョブは作成時の方式のまま進みます。"
            : ""
        }`}
        confirmLabel="移す"
        loading={assign.isPending}
        onConfirm={() => pending && assign.mutate(pending)}
        onClose={() => setPending(null)}
      />
    </section>
  );
}

export function AiUsagePoliciesPage() {
  const query = useQuery({ queryKey: policyKeys.all, queryFn: fetchPolicies });
  const [editing, setEditing] = useState<Policy | "new" | null>(null);
  const [policyFilter, setPolicyFilter] = useState("");

  return (
    <AdminFrame title="AI利用ポリシー">
      <QueryState query={query}>
        {(list) => (
          <div className="form-stack">
            <p>
              AI素材整理の利用許可・文字起こし方式・利用量制限をまとめたものです。各組織は1つのポリシーに所属し、
              ポリシーの変更は所属するすべての組織にすぐ反映されます。新しい組織には標準のポリシーが適用されます。
            </p>
            <div className="settings-actions">
              <Button type="button" onClick={() => setEditing("new")}>
                ポリシーを追加
              </Button>
            </div>
            <PolicyTable
              list={list}
              onEdit={setEditing}
              onShowOrganizations={(policy) => setPolicyFilter(String(policy.id))}
            />
            <OrganizationAssignments
              list={list}
              policyFilter={policyFilter}
              onPolicyFilter={setPolicyFilter}
            />
            <AiSystemSettingsPanel />
            <Modal
              open={editing !== null}
              title={editing === "new" ? "ポリシーを追加" : "ポリシーを編集"}
              onClose={() => setEditing(null)}
            >
              {editing !== null && (
                <PolicyForm
                  key={editing === "new" ? "new" : editing.id}
                  policy={editing === "new" ? undefined : editing}
                  list={list}
                  onDone={() => setEditing(null)}
                />
              )}
            </Modal>
          </div>
        )}
      </QueryState>
    </AdminFrame>
  );
}
