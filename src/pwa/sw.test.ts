import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

const ORIGIN = "https://app.example";
const html = (version: string) =>
  `<script type="module" src="/assets/index-${version}.js"></script><div id="root"></div>`;

type Handler = (event: FetchEventLike) => void;
type FetchEventLike = {
  request: { url: string; method: string; mode: string };
  respondWith?: (response: Promise<Response>) => void;
  waitUntil: (work: Promise<unknown>) => void;
};

let handlers: Record<string, Handler>;
let store: Map<string, Response>;
let windows: {
  url: string;
  focus: () => Promise<void>;
  postMessage: (message: unknown) => void;
}[];
let openWindow: ReturnType<typeof vi.fn<(path: string) => Promise<void>>>;
let showNotification: ReturnType<
  typeof vi.fn<(title: string, options: NotificationOptions) => Promise<void>>
>;
let network: ReturnType<typeof vi.fn<(path: string) => Promise<Response>>>;

const pathOf = (input: string | { url: string }) =>
  new URL(typeof input === "string" ? input : input.url, ORIGIN).pathname;

beforeEach(() => {
  handlers = {};
  store = new Map();
  windows = [];
  openWindow = vi.fn(() => Promise.resolve());
  showNotification = vi.fn(() => Promise.resolve());
  network = vi.fn((path) => Promise.resolve(reply(`body of ${path}`)));
  const cache = {
    match: (key: string) => Promise.resolve(store.get(pathOf(key))?.clone()),
    put: (key: string, value: Response) => {
      store.set(pathOf(key), value);
      return Promise.resolve();
    },
    add: async (key: string) => {
      const response = await network(pathOf(key));
      if (!response.ok) throw new TypeError("failed");
      store.set(pathOf(key), response);
    },
    keys: () =>
      Promise.resolve([...store.keys()].map((path) => ({ url: ORIGIN + path }))),
    delete: (key: { url: string }) => Promise.resolve(store.delete(pathOf(key))),
  };
  const scope = {
    location: { origin: ORIGIN },
    skipWaiting: vi.fn(),
    registration: { showNotification },
    clients: { matchAll: () => Promise.resolve(windows), openWindow },
    addEventListener: (name: string, handler: Handler) =>
      void (handlers[name] = handler),
  };
  // public のファイルはビルドを通さず配信するので、配信する内容をそのまま実行して確かめる。
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const run = new Function(
    "self",
    "caches",
    "fetch",
    readFileSync("public/sw.js", "utf8"),
  ) as (...args: unknown[]) => void;
  run(
    scope,
    { match: cache.match, open: () => Promise.resolve(cache) },
    (input: string | { url: string }) => network(pathOf(input)),
  );
});

describe("Service Worker", () => {
  it("オンラインでは常にサーバーの画面を返し、オフラインでは最後に開いた版をどの URL でも返す", async () => {
    network.mockImplementation((path) =>
      Promise.resolve(path.startsWith("/assets/") ? reply("js") : page(html("1"))),
    );
    await open("/organizations/1/drive");
    network.mockImplementation((path) =>
      Promise.resolve(path.startsWith("/assets/") ? reply("js") : page(html("2"))),
    );
    expect(await text(open("/"))).toBe(html("2"));

    network.mockRejectedValue(new TypeError("offline"));
    expect(await text(open("/organizations/1/ai-batch"))).toBe(html("2"));
    expect(await text(load("/assets/index-2.js"))).toBe("js");
    // 前の版を開いたままの画面が使うファイルも残す。
    expect(store.has("/assets/index-1.js")).toBe(true);
  });

  it("URL に含まれるトークンをキャッシュのキーに残さない", async () => {
    network.mockImplementation(() => Promise.resolve(page(html("1"))));
    await open("/auth/verify?token=secret&purpose=login");
    expect([...store.keys()].sort()).toEqual(["/assets/index-1.js", "/index.html"]);
  });

  it("停止中の 503 はそのまま見せ、保存済みの画面も置き換えない", async () => {
    network.mockImplementation(() => Promise.resolve(page(html("1"))));
    await open("/");
    network.mockImplementation(() => Promise.resolve(page("メンテナンス中です", 503)));
    const response = await open("/");
    expect(response?.status).toBe(503);
    expect(await store.get("/index.html")?.text()).toBe(html("1"));
  });

  it("新しい版のファイルがそろわなければ、保存済みの版を残す", async () => {
    network.mockImplementation(() => Promise.resolve(page(html("1"))));
    await open("/");
    network.mockImplementation((path) =>
      Promise.resolve(path.startsWith("/assets/") ? reply("", 404) : page(html("2"))),
    );
    await open("/");
    expect(await store.get("/index.html")?.text()).toBe(html("1"));
  });

  it("API・更新の確認・WASM・GET 以外には関与しない", async () => {
    expect(await load("https://api.example/api/v1/me")).toBeUndefined();
    expect(await load("/")).toBeUndefined();
    expect(await load("/assets/ort.wasm")).toBeUndefined();
    expect(await send("/assets/a.js", { method: "POST" })).toBeUndefined();
    expect(network).not.toHaveBeenCalled();
  });

  it("古いアセットから減らし、今の画面に要るファイルは残す", async () => {
    network.mockImplementation((path) =>
      Promise.resolve(path.startsWith("/assets/") ? reply("js") : page(html("1"))),
    );
    await open("/");
    for (let index = 0; index < 70; index++) await load(`/assets/chunk-${index}.js`);
    await open("/");
    expect(store.has("/assets/index-1.js")).toBe(true);
    expect(store.has("/assets/chunk-0.js")).toBe(false);
    expect(store.has("/assets/chunk-69.js")).toBe(true);
    expect(store.size).toBe(61);
  });
});

describe("完了の通知", () => {
  const emit = async (name: string, event: object) => {
    let work: Promise<unknown> | undefined;
    const emitted = {
      ...event,
      waitUntil: (value: Promise<unknown>) => (work = value),
    };
    handlers[name](emitted as unknown as FetchEventLike);
    await work;
  };
  const click = (path?: unknown) =>
    emit("notificationclick", { notification: { close: vi.fn(), data: { path } } });

  it("結果の種類だけを伝え、中身を読めなくても必ず通知を出す", async () => {
    await emit("push", {
      data: {
        json: () => ({
          outcome: "completed",
          tag: "ai-1",
          path: "/organizations/1/drive",
        }),
      },
    });
    expect(showNotification).toHaveBeenLastCalledWith(
      "AI素材整理",
      expect.objectContaining({ body: "完了しました。", tag: "ai-1" }),
    );
    await emit("push", { data: null });
    expect(showNotification).toHaveBeenLastCalledWith(
      "AI素材整理",
      expect.objectContaining({ body: "処理が終わりました。" }),
    );
  });

  it("開いている画面があればその中で移動し、無ければ新しく開く", async () => {
    const path = "/organizations/1/ai-batch?submission=5";
    const share = { url: `${ORIGIN}/share/abc`, focus: vi.fn(), postMessage: vi.fn() };
    windows = [share];
    await click(path);
    expect(openWindow).toHaveBeenLastCalledWith(path);
    expect(share.postMessage).not.toHaveBeenCalled();

    const page = {
      url: `${ORIGIN}/settings/user`,
      focus: vi.fn(),
      postMessage: vi.fn(),
    };
    windows = [share, page];
    openWindow.mockClear();
    await click(path);
    expect(page.focus).toHaveBeenCalledOnce();
    expect(page.postMessage).toHaveBeenCalledWith({ type: "open-result", path });
    expect(openWindow).not.toHaveBeenCalled();
  });

  it("組織の画面以外の行き先は開かない", async () => {
    for (const path of ["https://evil.example/", "//evil.example", undefined, 1]) {
      await click(path);
      expect(openWindow).toHaveBeenLastCalledWith("/");
    }
  });
});

const open = (path: string) => send(path, { mode: "navigate" });
const load = (path: string) => send(path, {});

async function send(path: string, options: { method?: string; mode?: string }) {
  let response: Promise<Response> | undefined;
  const work: Promise<unknown>[] = [];
  handlers.fetch({
    request: {
      url: new URL(path, ORIGIN).href,
      method: options.method ?? "GET",
      mode: options.mode ?? "cors",
    },
    respondWith: (value) => void (response = value),
    waitUntil: (value) => void work.push(value),
  });
  const result = await response;
  await Promise.all(work);
  return result;
}

const text = async (response: Promise<Response | undefined>) =>
  (await response)?.text();

function reply(body: string, status = 200, type = "text/javascript") {
  const response = new Response(body, { status, headers: { "Content-Type": type } });
  // 同一オリジンの応答だけを保存する判定に合わせる。
  const basic = (target: Response): Response => {
    const clone = target.clone.bind(target);
    Object.defineProperty(target, "type", { value: "basic" });
    target.clone = () => basic(clone());
    return target;
  };
  return basic(response);
}

const page = (body: string, status = 200) =>
  reply(body, status, "text/html; charset=utf-8");
