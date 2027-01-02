import { z } from "zod";

/** 端末に残す内容。サーバーが、読むのに要る項目だけを選んで返す。 */
export const offlineTranscriptSchema = z.object({
  drive_item_id: z.number(),
  version: z.string(),
  name: z.string(),
  summary: z.string().nullable(),
  materials: z.array(
    z.object({
      start_ms: z.number(),
      end_ms: z.number(),
      title: z.string().nullish(),
      summary: z.string().nullish(),
      // 文章区間の無い古い結果だけが持つ。
      text: z.string().nullish(),
    }),
  ),
  sentences: z.array(
    z.object({ start_ms: z.number(), end_ms: z.number(), text: z.string() }),
  ),
});
export type OfflineTranscript = z.infer<typeof offlineTranscriptSchema>;

/** 利用者と組織ごとに分け、ほかの利用者や組織のものと混ざらないようにする。 */
export type OfflineKey = [userId: number, organizationId: number, itemId: number];

/** 一覧と、消す順番を決めるための情報。大きな本文を読まずに扱えるよう、本文とは分けて持つ。 */
export type OfflineEntry = {
  userId: number;
  organizationId: number;
  itemId: number;
  name: string;
  version: string;
  bytes: number;
  viewedAt: number;
};

/** サーバーで権限を確かめた組織と、その時刻。 */
export type OfflineOrganization = {
  userId: number;
  organizationId: number;
  name: string;
  checkedAt: number;
};

const ENTRIES = "entries";
const CONTENTS = "contents";
const ORGANIZATIONS = "organizations";

export const keyOf = (entry: OfflineEntry): OfflineKey => [
  entry.userId,
  entry.organizationId,
  entry.itemId,
];

export const readEntries = () =>
  run<OfflineEntry[]>("readonly", ([entries]) => entries.getAll());

export const readOrganizations = () =>
  run<OfflineOrganization[]>("readonly", ([, , organizations]) =>
    organizations.getAll(),
  );

export const readContent = (key: OfflineKey) =>
  run<OfflineTranscript | undefined>("readonly", ([, contents]) => contents.get(key));

export const putEntry = (entry: OfflineEntry, content: OfflineTranscript) =>
  run("readwrite", ([entries, contents]) => {
    entries.put(entry);
    contents.put(content, keyOf(entry));
  });

export const deleteEntries = (keys: OfflineKey[]) =>
  run("readwrite", ([entries, contents]) =>
    keys.forEach((key) => {
      entries.delete(key);
      contents.delete(key);
    }),
  );

export const putOrganization = (organization: OfflineOrganization) =>
  run("readwrite", ([, , organizations]) => void organizations.put(organization));

export const deleteOrganization = (userId: number, organizationId: number) =>
  run("readwrite", ([entries, contents, organizations]) => {
    // 配列は数値より後に並ぶので、この組織のすべてのファイルが範囲に入る。
    const range = IDBKeyRange.bound(
      [userId, organizationId],
      [userId, organizationId, []],
    );
    entries.delete(range);
    contents.delete(range);
    organizations.delete([userId, organizationId]);
  });

export const clearAll = () =>
  run("readwrite", (stores) => stores.forEach((store) => store.clear()));

/** 3つの表を1つの transaction で扱い、途中で閉じられても、本文だけが残るようなずれを作らない。 */
async function run<T = void>(
  mode: IDBTransactionMode,
  action: (stores: IDBObjectStore[]) => IDBRequest | void,
): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const names = [ENTRIES, CONTENTS, ORGANIZATIONS];
      const transaction = database.transaction(names, mode);
      const request = action(names.map((name) => transaction.objectStore(name)));
      transaction.oncomplete = () => resolve(request?.result as T);
      // 容量が足りないと、書き込みの要求ではなく transaction の終わりに失敗することがある。
      transaction.onabort = () =>
        reject(transaction.error ?? new Error("端末への保存が中断されました。"));
    });
  } finally {
    // 開いたままにすると、ほかのタブで新しい版に上げられない。
    database.close();
  }
}

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("mitsubachi-offline", 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      database.createObjectStore(ENTRIES, {
        keyPath: ["userId", "organizationId", "itemId"],
      });
      database.createObjectStore(CONTENTS);
      database.createObjectStore(ORGANIZATIONS, {
        keyPath: ["userId", "organizationId"],
      });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("端末の保存領域を開けませんでした。"));
  });
}
