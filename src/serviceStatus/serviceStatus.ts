import { useSyncExternalStore } from "react";

/**
 * サーバーの状態。
 * - update / maintenance: 停止中。サーバーが返した種類をそのまま表す。
 * - unreachable: 停止中だったサーバーが、停止の応答も返さなくなった。
 * - updated: 復帰し、この画面より新しい版が公開されている。
 */
export type ServiceStatus =
  "available" | "update" | "maintenance" | "unreachable" | "updated";

const suspensions: Record<string, "update" | "maintenance"> = {
  service_update: "update",
  service_maintenance: "maintenance",
};

export const suspensionMessages = {
  update: "アップデート中です。しばらくお待ちください。",
  maintenance: "メンテナンス中です。しばらくお待ちください。",
};

let status: ServiceStatus = "available";
const listeners = new Set<() => void>();

export function setServiceStatus(next: ServiceStatus) {
  if (status === next) return;
  status = next;
  listeners.forEach((listener) => listener());
}

export function useServiceStatus() {
  return useSyncExternalStore(subscribe, () => status);
}

/** 停止中の応答なら、その種類を返す。ほかの 503 は停止とみなさない。 */
export function suspensionFrom(httpStatus: number, body: unknown) {
  if (httpStatus !== 503 || typeof body !== "object" || body === null) return null;
  const { error } = body as { error?: unknown };
  if (typeof error !== "object" || error === null) return null;
  const { code } = error as { code?: unknown };
  return typeof code === "string" ? (suspensions[code] ?? null) : null;
}

/** どの API 呼び出しからでも、停止の応答を受け取ったら画面全体の状態に反映する。 */
export function observeServiceResponse(httpStatus: number, body: unknown) {
  const suspension = suspensionFrom(httpStatus, body);
  if (suspension) setServiceStatus(suspension);
}

export function isServiceSuspensionCode(code: string | undefined) {
  return code !== undefined && code in suspensions;
}

/** 停止の案内と同じ内容か。個々の操作の失敗として重ねて通知しないために使う。 */
export function repeatsSuspensionNotice(message: string) {
  return (
    (status === "update" || status === "maintenance") &&
    message.includes(suspensionMessages[status])
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
