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
  // 内容に合わせて名前を変更するか。未指定は変更しない。
  rename: z.boolean().optional(),
  folderMode: z.enum(["none", "original", "ai"]).optional(),
  groupSplitFiles: z.boolean().optional(),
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
  let scope =
    saved?.scope === "split" &&
    !(saved.rename === true && options.gemini && options.transcription !== "none")
      ? "split"
      : scopes[scopes.length - 1];
  if (saved?.mode && (saved.mode === "server") !== (options.transcription === "cloud"))
    scope = "split";
  let mode: AudioMode | null = null;
  if (scope !== "split") {
    mode =
      options.transcription === "cloud"
        ? "server"
        : saved?.mode === "standard" || capability !== "available"
          ? "standard"
          : "fast";
  }
  const output: AudioOutput = saved ? (saved.output ?? "split") : "rename";
  const rename = scope === "full" && saved?.rename === true;
  // 旧設定の分割時のフォルダ指定は維持する。元ファイル保存時には
  // フォルダ作成の指定を無効にし、分割へ戻したときの選択だけ覚えておく。
  const groupSplitFiles =
    saved?.groupSplitFiles ??
    (output === "split" && saved?.folderMode !== undefined
      ? saved.folderMode !== "none"
      : true);
  const folderMode = folderModeFor({ output, rename, groupSplitFiles, scope });
  return {
    scope,
    output,
    rename,
    folderMode,
    groupSplitFiles,
    mode,
    model:
      mode === null
        ? null
        : mode === "server" || (mode !== "fast" && saved?.model === "large")
          ? "auto"
          : (saved?.model ?? "auto"),
    destination: "current",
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

// リクエストの保存先は表示中の保存形式と命名設定から決める。
export function folderModeFor(
  settings: Pick<AudioRunSettings, "output" | "rename" | "groupSplitFiles" | "scope">,
): "none" | "original" | "ai" {
  if (settings.output !== "split" || settings.groupSplitFiles !== true) return "none";
  return settings.scope === "full" && settings.rename ? "ai" : "original";
}
