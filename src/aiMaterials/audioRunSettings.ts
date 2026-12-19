import { useEffect, useState } from "react";
import { z } from "zod";
import type { AudioOrganizingOptions } from "./audioJobs";

export const audioMode = z.enum(["standard", "fast", "server"]);
export const audioModel = z.enum(["auto", "small", "medium", "large"]);
export const audioScope = z.enum(["split", "transcription", "full"]);
// split：素材を切り出す。rename：元ファイルを分割・移動せずに処理する（保存値の互換のため名前は従来のまま）。
export const audioOutput = z.enum(["split", "rename"]);
const storedSettings = z.object({
  scope: audioScope,
  output: audioOutput.optional(),
  // 全体補正の結果でファイル名を変えるか。旧保存設定（未指定）は従来どおり変える。
  rename: z.boolean().optional(),
  mode: audioMode.nullable(),
  model: audioModel.nullable(),
  destination: z.enum(["current", "folder", "auto"]),
  folderId: z.number().int().positive().nullable(),
  folderName: z.string(),
});
export type AudioRunSettings = z.infer<typeof storedSettings>;
export type AudioMode = z.infer<typeof audioMode>;
export type AudioModel = z.infer<typeof audioModel>;
export type AudioOutput = z.infer<typeof audioOutput>;
export type BrowserCapability = "checking" | "available" | "unavailable";

export const modeLabels: Record<AudioMode, string> = {
  standard: "ブラウザ（標準）",
  fast: "ブラウザ（高速）",
  server: "サーバー",
};
export const modelLabels: Record<AudioModel, string> = {
  auto: "自動",
  small: "小",
  medium: "中",
  large: "大",
};

export function useBrowserCapability(): BrowserCapability {
  const [capability, setCapability] = useState<BrowserCapability>("checking");
  useEffect(() => {
    let alive = true;
    const check = async () => {
      const gpu = (
        navigator as Navigator & {
          gpu?: { requestAdapter(): Promise<object | null> };
        }
      ).gpu;
      const adapter = await gpu?.requestAdapter();
      return adapter ? "available" : "unavailable";
    };
    const timeout = window.setTimeout(() => {
      if (alive)
        setCapability((current) => (current === "checking" ? "unavailable" : current));
    }, 3000);
    void check().then(
      (result) => {
        if (alive) setCapability(result);
      },
      () => {
        if (alive) setCapability("unavailable");
      },
    );
    return () => {
      alive = false;
      window.clearTimeout(timeout);
    };
  }, []);
  return capability;
}

export function audioScopes(options: AudioOrganizingOptions) {
  if (options.transcription === "none") return ["split"] as const;
  if (!options.gemini) return ["split", "transcription"] as const;
  return ["split", "transcription", "full"] as const;
}

export function normalizeAudioRunSettings(
  options: AudioOrganizingOptions,
  capability: BrowserCapability,
  saved?: AudioRunSettings,
): AudioRunSettings {
  const scopes = audioScopes(options);
  let scope = saved?.scope ?? scopes[scopes.length - 1];
  if (!scopes.some((allowed) => allowed === scope))
    scope = saved?.output === "rename" ? scopes[scopes.length - 1] : "split";
  // テナント変更で保存済みのブラウザ設定をサーバー実行に切り替えない。
  if (
    saved?.mode &&
    (saved.mode === "server") !== (options.transcription === "cloud")
  ) {
    scope = "split";
  }
  let mode: AudioMode | null = null;
  if (scope !== "split") {
    mode =
      options.transcription === "cloud"
        ? "server"
        : saved?.mode === "standard" || capability !== "available"
          ? "standard"
          : "fast";
  }
  // 未保存設定は元ファイル維持。旧保存設定で output がなければ物理分割。
  const output: AudioOutput =
    scope !== "split" && (!saved || saved.output === "rename") ? "rename" : "split";
  const destination =
    (saved?.destination === "auto" && scope !== "full") || output === "rename"
      ? "current"
      : (saved?.destination ?? "current");
  // 未保存設定はファイル名を変えない。
  const rename = scope === "full" && (saved ? (saved.rename ?? true) : false);
  return {
    scope,
    ...(output === "rename" ? { output } : {}),
    ...(scope === "full" ? { rename } : {}),
    mode,
    model:
      mode === null
        ? null
        : mode === "server" || (mode !== "fast" && saved?.model === "large")
          ? "auto"
          : (saved?.model ?? "auto"),
    destination,
    folderId: saved?.folderId ?? null,
    folderName: saved?.folderName ?? "",
  };
}

function audioRunSettingsKey(org: number | null, actor?: number) {
  return `drive-audio-settings:${org}:${actor}`;
}

function readAudioRunSettings(org: number | null, actor?: number) {
  try {
    return storedSettings.parse(
      JSON.parse(localStorage.getItem(audioRunSettingsKey(org, actor)) ?? "null"),
    );
  } catch {
    return undefined;
  }
}

export function useStoredAudioRunSettings(org: number | null, actor?: number) {
  const key = audioRunSettingsKey(org, actor);
  const [latest, setLatest] = useState<{ key: string; settings: AudioRunSettings }>();
  return {
    saved: latest?.key === key ? latest.settings : readAudioRunSettings(org, actor),
    save: (settings: AudioRunSettings) => {
      setLatest({ key, settings });
      try {
        localStorage.setItem(key, JSON.stringify(settings));
      } catch {
        /* ブラウザで保存が無効な場合も当セッションでは利用できる。 */
      }
    },
  };
}

export type AudioCheck = "transcription" | "organizing" | "split" | "rename";
export type AudioChoice = {
  checked: boolean;
  disabled: boolean;
  // 選べない理由。組織の設定によるものは画面に表示する。
  reason?: string;
  byPolicy?: boolean;
};

export const audioCheckLabels: Record<AudioCheck, string> = {
  transcription: "文字起こし",
  organizing: "内容整理",
  split: "素材を分割する",
  rename: "AIでファイル名を変更する",
};
const summaryLabels: Record<AudioCheck, string> = {
  transcription: "文字起こし",
  organizing: "内容整理",
  split: "素材分割",
  rename: "AI命名",
};
const policyReason = "組織の設定で利用できません";

// 素材分割もファイル名変更もしなければ、元のファイルと名前をそのまま保つ。
// 文字起こしも素材分割もしない組み合わせは処理がないため選べない。
export function audioChecks(
  options: AudioOrganizingOptions,
  settings: AudioRunSettings,
): Record<AudioCheck, AudioChoice> {
  const scopes: readonly string[] = audioScopes(options);
  const transcribing = settings.scope !== "split";
  const organizing = settings.scope === "full";
  const splitting = settings.output !== "rename";
  const policy = (allowed: boolean, choice: AudioChoice): AudioChoice =>
    allowed
      ? choice
      : { checked: false, disabled: true, reason: policyReason, byPolicy: true };
  return {
    transcription: policy(
      scopes.includes("transcription"),
      transcribing && !splitting
        ? { checked: true, disabled: true, reason: "素材を分割しない場合は必要です" }
        : { checked: transcribing, disabled: false },
    ),
    organizing: policy(
      scopes.includes("full"),
      transcribing
        ? { checked: organizing, disabled: false }
        : { checked: false, disabled: true, reason: "文字起こしが必要です" },
    ),
    split: !transcribing
      ? { checked: true, disabled: true, reason: "文字起こししない場合は必要です" }
      : { checked: splitting, disabled: false },
    rename: policy(
      scopes.includes("full"),
      organizing
        ? { checked: settings.rename === true, disabled: false }
        : { checked: false, disabled: true, reason: "内容整理が必要です" },
    ),
  };
}

export function withAudioCheck(
  settings: AudioRunSettings,
  check: AudioCheck,
  checked: boolean,
): AudioRunSettings {
  const next: AudioRunSettings = { ...settings };
  if (check === "transcription") next.scope = checked ? "transcription" : "split";
  if (check === "organizing") next.scope = checked ? "full" : "transcription";
  if (check === "split") {
    next.output = checked ? "split" : "rename";
    if (!checked) next.destination = "current";
  }
  if (check === "rename") next.rename = checked;
  if (next.scope === "split") next.output = "split";
  // 内容整理を入れ直してもファイル名の変更は明示した場合だけ。
  if (next.scope === "full") next.rename = next.rename === true;
  if (next.scope !== "full") {
    next.rename = false;
    if (next.destination === "auto") next.destination = "current";
  }
  return next;
}

// 通常時のステータスチップ。実行するAI処理とファイル操作を並べる。
export function audioRunSummary(settings: AudioRunSettings): string[] {
  const checks: AudioCheck[] = [];
  if (settings.scope !== "split") checks.push("transcription");
  if (settings.scope === "full") checks.push("organizing");
  if (settings.output !== "rename") checks.push("split");
  if (settings.scope === "full" && settings.rename) checks.push("rename");
  return checks.map((check) => summaryLabels[check]);
}
