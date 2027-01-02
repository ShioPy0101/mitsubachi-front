import "fake-indexeddb/auto";
import { beforeEach, expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import { ApiError } from "../api/errors";
import type { CurrentUser } from "../api/schemas";
import {
  OFFLINE_DAYS,
  disableOfflineTranscripts,
  discardOfflineTranscripts,
  enableOfflineTranscripts,
  lockOfflineTranscripts,
  offlineTranscriptsEnabled,
  readableTranscripts,
  saveTranscript,
  syncTranscripts,
} from "./offlineTranscripts";
import { clearAll, readContent, readEntries } from "./store";

vi.mock("../api/client");

const DAY = 86_400_000;
const user = (id: number, organizations = [1, 2]) =>
  ({
    id,
    memberships: organizations.map((organization) => ({
      status: "active",
      organization: { id: organization, name: `組織${organization}` },
    })),
  }) as unknown as CurrentUser;

/** サーバーにある文字起こし。値は本文で、版にもそのまま使う。 */
let files: Record<number, string>;
let failure: Error | undefined;
let quota: { quota?: number; usage?: number };

const content = (id: number) => ({
  drive_item_id: id,
  version: files[id],
  name: `音声${id}.mp3`,
  summary: null,
  materials: [],
  sentences: [{ start_ms: 0, end_ms: 1000, text: files[id] }],
});
const save = (itemId: number, organizationId = 1, userId = 1) =>
  saveTranscript(userId, { id: organizationId, name: `組織${organizationId}` }, itemId);
const savedIds = async () =>
  (await readEntries()).map(({ itemId }) => itemId).sort((a, b) => a - b);
const error = (status: number) => new ApiError(status, "拒否", [], "x");

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  localStorage.clear();
  await clearAll();
  files = { 1: "一", 2: "二", 3: "三" };
  failure = undefined;
  quota = { quota: 10_000_000_000, usage: 0 };
  vi.stubGlobal("navigator", {
    storage: {
      estimate: () => Promise.resolve(quota),
      persist: () => Promise.resolve(true),
    },
  });
  vi.mocked(apiRequest)
    .mockReset()
    .mockImplementation((path) => {
      if (failure) return Promise.reject(failure);
      const url = new URL(path, "https://api.example");
      const id = Number(url.pathname.split("/offline_transcripts/")[1]);
      if (id)
        return files[id]
          ? Promise.resolve({ data: content(id) })
          : Promise.reject(error(404));
      const ids = url.searchParams.getAll("ids[]").map(Number);
      return Promise.resolve({
        data: ids
          .filter((item) => files[item])
          .map((item) => ({ drive_item_id: item, version: files[item] })),
      });
    });
  enableOfflineTranscripts(1);
});

it("有効にした利用者が閲覧したものだけを、本文と一緒に残す", async () => {
  await save(1);
  await save(2, 1, 9);
  expect(await savedIds()).toEqual([1]);
  expect((await readContent([1, 1, 1]))?.sentences[0].text).toBe("一");

  await disableOfflineTranscripts();
  expect(await savedIds()).toEqual([]);
  await save(1);
  expect(await savedIds()).toEqual([]);
});

it("見られなくなったものを消し、変わったものを取り直す", async () => {
  for (const id of [1, 2, 3]) await save(id);
  delete files[1];
  files[2] = "直した本文";
  vi.mocked(apiRequest).mockClear();
  await syncTranscripts(user(1));
  expect(await savedIds()).toEqual([2, 3]);
  expect((await readContent([1, 1, 2]))?.sentences[0].text).toBe("直した本文");
  // 変わっていないものは取り直さない。
  expect(apiRequest).toHaveBeenCalledTimes(2);
});

it("組織の禁止・所属の終了では、その組織のものだけを消す", async () => {
  await save(1, 1);
  await save(2, 2);
  await syncTranscripts(user(1, [2]));
  expect(await savedIds()).toEqual([2]);

  failure = error(403);
  await syncTranscripts(user(1));
  expect(await savedIds()).toEqual([]);
  expect(offlineTranscriptsEnabled(1)).toBe(true);
});

it("通信できない間は残し、最後の確認から14日で見せなくなり、次の確認で消す", async () => {
  await save(1);
  failure = new TypeError("offline");
  vi.setSystemTime(Date.now() + (OFFLINE_DAYS - 1) * DAY);
  await syncTranscripts(user(1));
  expect((await readableTranscripts())[0].entries).toHaveLength(1);

  vi.setSystemTime(Date.now() + 2 * DAY);
  expect(await readableTranscripts()).toEqual([]);
  await syncTranscripts(user(1));
  expect(await savedIds()).toEqual([]);
});

it("権限を確かめると期限が延び、確認より前に時計を戻した端末では見せない", async () => {
  await save(1);
  vi.setSystemTime(Date.now() + 10 * DAY);
  await syncTranscripts(user(1));
  vi.setSystemTime(Date.now() + 10 * DAY);
  expect(await readableTranscripts()).toHaveLength(1);
  vi.setSystemTime(Date.now() - 11 * DAY);
  expect(await readableTranscripts()).toEqual([]);
});

it("ログインの期限が切れると隠し、本人に戻ると見せ、別の利用者には渡さない", async () => {
  await save(1);
  lockOfflineTranscripts();
  expect(await readableTranscripts()).toEqual([]);
  await syncTranscripts(user(1));
  expect(await readableTranscripts()).toHaveLength(1);

  lockOfflineTranscripts();
  await syncTranscripts(user(2));
  expect(await savedIds()).toEqual([]);
  expect(offlineTranscriptsEnabled(1)).toBe(false);
});

it("ログアウトで消し、設定は残す。通信の途中でログアウトしても残さない", async () => {
  await save(1);
  await discardOfflineTranscripts();
  expect(await savedIds()).toEqual([]);
  expect(offlineTranscriptsEnabled(1)).toBe(true);

  await syncTranscripts(user(1));
  const saving = save(1);
  lockOfflineTranscripts();
  await saving;
  expect(await savedIds()).toEqual([]);
});

it("端末の空き容量に合わせ、閲覧したのが古いものから消す", async () => {
  await save(1);
  vi.setSystemTime(Date.now() + 1000);
  await save(2);
  const [{ bytes }] = await readEntries();
  // 空き（保存済みの分を含む）の1割が、2.5件分になる。
  quota = { quota: bytes * 23, usage: 0 };
  vi.setSystemTime(Date.now() + 1000);
  await save(3);
  expect(await savedIds()).toEqual([2, 3]);

  // 1件も入らない端末では、保存済みのものを消さずに見送る。
  quota = { quota: 0, usage: 0 };
  files[4] = "とても長い本文".repeat(100);
  await save(4);
  expect(await savedIds()).toEqual([2, 3]);
});

it("使ったことの無いブラウザでは、確認の通信も保存領域の準備もしない", async () => {
  localStorage.clear();
  const open = vi.spyOn(indexedDB, "open");
  await syncTranscripts(user(1));
  await discardOfflineTranscripts();
  expect(open).not.toHaveBeenCalled();
  expect(apiRequest).not.toHaveBeenCalled();
});
