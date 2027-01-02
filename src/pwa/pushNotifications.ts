import { z } from "zod";

import { apiRequest } from "../api/client";

const PATH = "/api/v1/me/push_subscription";
// この端末で通知を有効にした利用者。ブラウザの登録は利用者を区別しないので、端末に覚えておく。
const OWNER_KEY = "mitsubachi:push-user";

/** iOS では、ホーム画面のアプリとして開いたときだけ使える。 */
export function supportsPushNotifications() {
  return (
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
  );
}

/** サーバーが通知を送れなければ null。 */
export async function fetchPushKey(signal?: AbortSignal) {
  const reply = z
    .object({ data: z.object({ public_key: z.string().nullable() }) })
    .parse(await apiRequest(PATH, { signal }));
  return reply.data.public_key;
}

export function pushNotificationsEnabled(userId: number) {
  return Notification.permission === "granted" && owner() === String(userId);
}

/** 許可の確認を出せるのは利用者の操作の直後だけなので、ほかの通信より先に求める。 */
export async function enablePushNotifications(userId: number, publicKey: string) {
  if ((await Notification.requestPermission()) !== "granted")
    throw new Error(
      "通知が許可されませんでした。ブラウザか端末の設定で、通知を許可してください。",
    );
  await subscribe(publicKey);
  localStorage.setItem(OWNER_KEY, String(userId));
}

export async function disablePushNotifications() {
  await unsubscribe();
  localStorage.removeItem(OWNER_KEY);
}

/** ログアウトの間だけ止める。通信できなくてもログアウトは妨げない。 */
export async function pausePushNotifications() {
  await unsubscribe().catch(() => undefined);
}

/**
 * 画面を開いたときに、端末の登録を設定に合わせる。ブラウザが登録を作り直すことも、サーバーの鍵が替わることもある。
 * 前の利用者の登録が残っていれば取り消す。
 */
export async function syncPushNotifications(userId: number) {
  if (!supportsPushNotifications()) return;
  try {
    if (!pushNotificationsEnabled(userId)) {
      await unsubscribe();
      return;
    }
    const publicKey = await fetchPushKey();
    if (publicKey) await subscribe(publicKey);
  } catch {
    // 通知の都合で画面の利用を止めない。次に開いたときにもう一度合わせる。
  }
}

/** 通知を押したときに、開いている画面へ Service Worker から届く。 */
export function onNotificationOpened(open: (path: string) => void) {
  if (!("serviceWorker" in navigator)) return;
  const container = navigator.serviceWorker;
  const receive = ({ data }: MessageEvent<{ type?: string; path?: string } | null>) => {
    if (data?.type === "open-result" && data.path) open(data.path);
  };
  container.addEventListener("message", receive);
  return () => container.removeEventListener("message", receive);
}

async function subscribe(publicKey: string) {
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration)
    throw new Error("通知を準備できませんでした。画面を再読み込みしてお試しください。");
  const current = await registration.pushManager.getSubscription();
  // 前の鍵で作った登録には、もう送れない。
  if (current && !usesKey(current, publicKey)) await current.unsubscribe();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: publicKey,
  });
  const { keys } = subscription.toJSON();
  await apiRequest(PATH, {
    method: "POST",
    body: { endpoint: subscription.endpoint, p256dh: keys?.p256dh, auth: keys?.auth },
  });
}

async function unsubscribe() {
  if (!supportsPushNotifications()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await subscription.unsubscribe();
  // 端末で取り消した時点で届かなくなる。サーバーの記録は、伝わらなくても次の送信で消える。
  await apiRequest(PATH, {
    method: "DELETE",
    body: { endpoint: subscription.endpoint },
  }).catch(() => undefined);
}

function usesKey({ options }: PushSubscription, publicKey: string) {
  if (!options.applicationServerKey) return true;
  const bytes = String.fromCharCode(...new Uint8Array(options.applicationServerKey));
  return (
    btoa(bytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "") ===
    publicKey
  );
}

function owner() {
  return localStorage.getItem(OWNER_KEY);
}
