import { useEffect, useState } from "react";
import { z } from "zod";
import type { AudioOrganizingOptions } from "./audioJobs";
import type { ProcessingMode } from "./audioPreferences";

export const audioMode = z.enum(["standard", "fast", "server"]);
export const audioModel = z.enum(["auto", "small", "medium", "large"]);
export const audioScope = z.enum(["split", "transcription", "full"]);
// split：素材を切り出す。rename：元ファイルを分割・移動せずに処理する（保存値の互換のため名前は従来のまま）。
export const audioOutput = z.enum(["split", "rename"]);
const storedSettings = z.object({
  scope: audioScope,
  output: audioOutput.optional(),
  // 内容に合わせて名前を変更するか。保存値で未指定なら変更しない。
  rename: z.boolean().optional(),
  folderMode: z.enum(["none", "original", "ai", "existing"]).optional(),
  mode: audioMode.nullable(),
  model: audioModel.nullable(),
  destination: z.enum(["current", "folder", "auto"]),
  folderId: z.number().int().positive().nullable(),
  folderName: z.string(),
});
export type AudioRunSettings = z.infer<typeof storedSettings> & {
  // 内容に合う既存のフォルダへ振り分けるか。開始のたびに選ぶ保存先なので、保存値には含めない。
  placeByContent?: boolean;
};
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

// 内容に合う既存のフォルダを選べるか。返さない（更新前の）API では選べない。
export function canPlaceByContent(options: AudioOrganizingOptions) {
  return (
    options.content_placement === true &&
    options.gemini &&
    options.transcription !== "none"
  );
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
  // 初回だけ改名を既定で有効にする。保存済みの設定は、未指定（旧形式）も含めて利用者の選択を優先する。
  const rename = scope === "full" && (saved ? saved.rename === true : true);
  const folderMode = folderModeFor({ output, rename, scope });
  return {
    scope,
    output,
    rename,
    folderMode,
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

// 画面ごとに別の設定を覚える。
function audioRunSettingsKey(mode: ProcessingMode, org: number | null, actor?: number) {
  return `${mode}-audio-settings:${org}:${actor}`;
}

function readAudioRunSettings(key: string) {
  try {
    return storedSettings.parse(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return undefined;
  }
}

export function useStoredAudioRunSettings(
  org: number | null,
  actor?: number,
  mode: ProcessingMode = "drive",
) {
  const key = audioRunSettingsKey(mode, org, actor);
  const [latest, setLatest] = useState<{ key: string; settings: AudioRunSettings }>();
  return {
    saved: latest?.key === key ? latest.settings : readAudioRunSettings(key),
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

// リクエストの保存先は、表示中の保存形式・命名設定・保存先の選択から決める。
export function folderModeFor(
  settings: Pick<AudioRunSettings, "output" | "rename" | "scope" | "placeByContent">,
): "none" | "original" | "ai" | "existing" {
  if (settings.placeByContent && settings.scope === "full") return "existing";
  if (settings.output === "rename") return "none";
  return settings.scope === "full" && settings.rename ? "ai" : "original";
}

// 切り出しも解析も改名もしない組み合わせ。始めても何も起きないので、開始できないようにする。
export function audioRunDoesNothing(settings: AudioRunSettings) {
  return (
    settings.scope === "split" &&
    settings.output === "rename" &&
    folderModeFor(settings) === "none"
  );
}

/** 始める前の確認で、設定の全体を1行で示す。 */
export function audioRunSummary({ output, scope, rename }: AudioRunSettings) {
  return [
    output === "split" ? "個別の素材ファイルに分割" : "元ファイルのまま保存",
    scope === "split" ? "内容の解析なし" : "内容を解析",
    rename ? "内容に合わせて名前を変更" : "名前の変更なし",
  ].join("・");
}
