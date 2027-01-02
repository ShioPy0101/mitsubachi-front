import { z } from "zod";

import { apiRequest } from "../api/client";
import { ApiError } from "../api/errors";
import type { CurrentUser } from "../api/schemas";
import {
  clearAll,
  deleteEntries,
  deleteOrganization,
  keyOf,
  offlineTranscriptSchema,
  putEntry,
  putOrganization,
  readEntries,
  readOrganizations,
  type OfflineEntry,
  type OfflineOrganization,
} from "./store";

/** 権限を最後に確かめてから、通信せずに読める期間。 */
export const OFFLINE_DAYS = 14;
/** 1つの組織の上限。権限をまとめて確かめるAPIの上限と同じ。 */
const MAX_ITEMS = 200;
const MAX_BYTES = 50_000_000;
/** 端末の空きのうち、使ってよい割合。写真やほかのアプリのための空きを奪わない。 */
const FREE_SHARE = 0.1;

// この端末でオフライン保存を有効にした利用者。locked の間は、保存済みの内容も見せない。
const SETTING_KEY = "mitsubachi:offline";
const settingSchema = z.object({ userId: z.number(), locked: z.boolean() });

function readSetting() {
  try {
    return settingSchema.parse(JSON.parse(localStorage.getItem(SETTING_KEY) ?? ""));
  } catch {
    return null;
  }
}

function writeSetting(setting: z.infer<typeof settingSchema>) {
  localStorage.setItem(SETTING_KEY, JSON.stringify(setting));
}

export function supportsOfflineTranscripts() {
  return "indexedDB" in window;
}

export function offlineTranscriptsEnabled(userId: number) {
  return readSetting()?.userId === userId;
}

export function enableOfflineTranscripts(userId: number) {
  writeSetting({ userId, locked: false });
  // 容量が減ったときに、ブラウザが自動で消す対象から外れるよう頼む。断られても使える。
  void navigator.storage?.persist?.().catch(() => undefined);
}

export async function disableOfflineTranscripts() {
  localStorage.removeItem(SETTING_KEY);
  await clearAll();
}

/** ログインの期限が切れたとき。本人がログインし直せば続きを読めるよう、消さずに隠す。 */
export function lockOfflineTranscripts() {
  const setting = readSetting();
  if (setting && !setting.locked) writeSetting({ ...setting, locked: true });
}

/** ログアウトしたとき。設定は残し、同じ利用者がログインすると、閲覧したものからまた保存する。 */
export async function discardOfflineTranscripts() {
  if (!readSetting()) return;
  lockOfflineTranscripts();
  await clearAll().catch(() => undefined);
}

/** 通信できないときに見せてよい一覧。期限を過ぎた組織のものは含めない。 */
export async function readableTranscripts() {
  const setting = readSetting();
  if (!setting || setting.locked || !supportsOfflineTranscripts()) return [];
  const [entries, organizations] = await Promise.all([
    readEntries(),
    readOrganizations(),
  ]);
  return organizations
    .filter(({ userId, checkedAt }) => userId === setting.userId && isFresh(checkedAt))
    .map((organization) => ({
      ...organization,
      entries: entries
        .filter(
          (entry) =>
            entry.userId === organization.userId &&
            entry.organizationId === organization.organizationId,
        )
        .sort((a, b) => b.viewedAt - a.viewedAt),
    }))
    .filter((organization) => organization.entries.length > 0);
}

// 確認した時刻より前に時計を戻した端末では、経過した日数が分からないので、期限切れとして扱う。
function isFresh(checkedAt: number) {
  const elapsed = Date.now() - checkedAt;
  return elapsed >= -60_000 && elapsed <= OFFLINE_DAYS * 86_400_000;
}

const path = (organizationId: number) =>
  `/api/v1/organizations/${organizationId}/offline_transcripts`;

/** 閲覧した文字起こしを保存する。保存できなくても、閲覧の妨げにしない。 */
export async function saveTranscript(
  userId: number,
  organization: { id: number; name: string },
  itemId: number,
) {
  if (!offlineTranscriptsEnabled(userId)) return;
  try {
    await fetchAndStore(userId, organization, itemId, Date.now());
  } catch {
    // 文字起こしがまだ無い、通信できない、容量が足りないなど。次に閲覧したときにもう一度試す。
  }
}

async function fetchAndStore(
  userId: number,
  organization: { id: number; name: string },
  itemId: number,
  viewedAt: number,
) {
  const reply: unknown = await apiRequest(`${path(organization.id)}/${itemId}`);
  const content = z.object({ data: offlineTranscriptSchema }).parse(reply).data;
  const entry: OfflineEntry = {
    userId,
    organizationId: organization.id,
    itemId,
    name: content.name,
    version: content.version,
    bytes: new Blob([JSON.stringify(content)]).size,
    viewedAt,
  };
  if (!(await makeRoom(entry))) return;
  // 通信している間に、設定を無効にしたりログアウトしたりしたら残さない。
  const setting = readSetting();
  if (setting?.userId !== userId || setting.locked) return;
  await putOrganization({
    userId,
    organizationId: organization.id,
    name: organization.name,
    checkedAt: Date.now(),
  });
  await putEntry(entry, content);
}

/** 件数と容量の上限に収まるよう、最後に閲覧したのが古いものから消す。収められなければ false。 */
async function makeRoom(next: OfflineEntry) {
  const others = (await readEntries())
    .filter((entry) => keyOf(entry).join() !== keyOf(next).join())
    .sort((a, b) => a.viewedAt - b.viewedAt);
  let bytes = others.reduce((total, entry) => total + entry.bytes, 0);
  const limit = await byteLimit(bytes);
  if (next.bytes > limit) return false;
  let count = others.filter(
    ({ organizationId }) => organizationId === next.organizationId,
  ).length;
  const removed: OfflineEntry[] = [];
  for (const entry of others) {
    const sameOrganization = entry.organizationId === next.organizationId;
    if (bytes + next.bytes > limit || (sameOrganization && count >= MAX_ITEMS)) {
      removed.push(entry);
      bytes -= entry.bytes;
      if (sameOrganization) count -= 1;
    }
  }
  if (removed.length) await deleteEntries(removed.map(keyOf));
  return true;
}

/** ブラウザが示す空きは概算。分からない端末では固定の上限だけを使う。 */
async function byteLimit(stored: number) {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  if (estimate?.quota === undefined || estimate.usage === undefined) return MAX_BYTES;
  const free = Math.max(0, estimate.quota - estimate.usage) + stored;
  return Math.min(MAX_BYTES, Math.floor(free * FREE_SHARE));
}

const versionsSchema = z.object({
  data: z.array(z.object({ drive_item_id: z.number(), version: z.string() })),
});

/**
 * 通信できるときに、保存済みの内容を今の権限と内容に合わせる。見られなくなったものを消し、変わったものを取り直す。
 * 通信の失敗では何も消さず、期限（最後に確かめてから14日）に任せる。
 */
export async function syncTranscripts(user: CurrentUser) {
  // 使ったことの無いブラウザには、保存領域も作らない。
  if (!supportsOfflineTranscripts() || !readSetting()) return;
  if (!offlineTranscriptsEnabled(user.id)) {
    // 前の利用者が残したもの。設定も、別の利用者に引き継がない。
    await disableOfflineTranscripts();
    return;
  }
  writeSetting({ userId: user.id, locked: false });
  const entries = await readEntries();
  for (const organization of await readOrganizations()) {
    const membership = user.memberships.find(
      (candidate) =>
        candidate.status === "active" &&
        candidate.organization.id === organization.organizationId,
    );
    if (
      organization.userId !== user.id ||
      !membership ||
      !(await syncOrganization(
        { ...organization, name: membership.organization.name },
        entries.filter(
          ({ organizationId }) => organizationId === organization.organizationId,
        ),
      ))
    )
      await deleteOrganization(organization.userId, organization.organizationId);
  }
}

/** @returns 組織のものを残してよければ true */
async function syncOrganization(
  organization: OfflineOrganization,
  entries: OfflineEntry[],
) {
  const { userId, organizationId: id, name } = organization;
  const query = entries.map(({ itemId }) => `ids[]=${itemId}`).join("&");
  let versions: Map<number, string>;
  try {
    const reply = versionsSchema.parse(await apiRequest(`${path(id)}?${query}`));
    versions = new Map(reply.data.map((entry) => [entry.drive_item_id, entry.version]));
  } catch (error) {
    // 組織が保存を禁止した、AIの利用や所属が止まった。
    if (error instanceof ApiError && [403, 404].includes(error.status)) return false;
    return isFresh(organization.checkedAt);
  }
  await deleteEntries(entries.filter(({ itemId }) => !versions.has(itemId)).map(keyOf));
  await putOrganization({ ...organization, checkedAt: Date.now() });
  for (const entry of entries) {
    const version = versions.get(entry.itemId);
    if (version === undefined || version === entry.version) continue;
    try {
      await fetchAndStore(userId, { id, name }, entry.itemId, entry.viewedAt);
    } catch (error) {
      if (error instanceof ApiError && [403, 404].includes(error.status))
        await deleteEntries([keyOf(entry)]);
    }
  }
  return true;
}
