import { useEffect, useState } from "react";
import { z } from "zod";
import type { AudioOrganizingOptions } from "./audioJobs";

export const audioMode = z.enum(["standard", "fast", "server"]);
export const audioModel = z.enum(["auto", "small", "medium", "large"]);
export const audioScope = z.enum(["split", "transcription", "full"]);
// 分割・整理：素材を切り出して整理・命名する。命名のみ：元ファイルを分割・移動せず名前だけを変える。
export const audioOutput = z.enum(["split", "rename"]);
const storedSettings = z.object({
  scope: audioScope,
  output: audioOutput.optional(),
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
  return {
    scope,
    ...(output === "rename" ? { output } : {}),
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
