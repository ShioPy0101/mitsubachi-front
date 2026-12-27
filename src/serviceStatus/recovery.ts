import { apiUrl } from "../api/client";
import { suspensionFrom, type ServiceStatus } from "./serviceStatus";

/**
 * 停止が続いているかを確かめる。
 * readiness は停止中も応答するため使わず、停止の対象になる live を使う。
 */
export async function checkService(): Promise<Exclude<ServiceStatus, "updated">> {
  try {
    const response = await fetch(apiUrl("/api/health/live"), {
      cache: "no-store",
      credentials: "omit",
    });
    if (response.ok) return "available";
    const body: unknown = await response.json().catch(() => null);
    return suspensionFrom(response.status, body) ?? "unreachable";
  } catch {
    return "unreachable";
  }
}

/** 公開中の index.html が、この画面とは別の版を読み込むかどうか。 */
export async function hasNewVersion(): Promise<boolean> {
  const entry = document
    .querySelector('script[type="module"][src]')
    ?.getAttribute("src");
  if (!entry) return false;
  try {
    const response = await fetch("/", { cache: "no-store" });
    return response.ok && !(await response.text()).includes(entry);
  } catch {
    return false;
  }
}
