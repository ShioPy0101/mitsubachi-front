export type ColorMode = "light" | "dark";

export const COLOR_MODE_STORAGE_KEY = "mitsubachi.colorMode";

// アプリの画面では、OS が上端の帯をこの色で塗る。ヘッダーの背景（--color-surface）に合わせる。
const themeColors: Record<ColorMode, string> = { light: "#ffffff", dark: "#191d24" };

export function applyColorMode(mode: ColorMode) {
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", themeColors[mode]);
  document.documentElement.dataset.colorMode = mode;
  document.documentElement.style.colorScheme = mode;
}

export function getInitialColorMode(): ColorMode {
  const storedMode = localStorage.getItem(COLOR_MODE_STORAGE_KEY);
  if (storedMode === "light" || storedMode === "dark") return storedMode;
  if (!window.matchMedia) return "light";

  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function persistColorMode(mode: ColorMode) {
  localStorage.setItem(COLOR_MODE_STORAGE_KEY, mode);
}
