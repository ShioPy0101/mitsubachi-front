import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

const ORIGIN = "https://app.example";
const html = (version: string) =>
  `<script type="module" src="/assets/index-${version}.js"></script><div id="root"></div>`;

type Handler = (event: FetchEventLike) => void;
type FetchEventLike = {
  request: {
    url: string;
    method: string;
    mode: string;
    formData?: () => Promise<unknown>;
  };
  respondWith?: (response: Promise<Response>) => void;
  waitUntil: (work: Promise<unknown>) => void;
};

let handlers: Record<string, Handler>;
let store: Map<string, Response>;
let network: ReturnType<typeof vi.fn<(path: string) => Promise<Response>>>;

const pathOf = (input: string | { url: string }) =>
  new URL(typeof input === "string" ? input : input.url, ORIGIN).pathname;

beforeEach(() => {
  handlers = {};
  store = new Map();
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
    addEventListener: (name: string, handler: Handler) =>
      void (handlers[name] = handler),
  };
  // public のファイルはビルドを通さず配信するので、配信する内容をそのまま実行して確かめる。
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const run = new Function(
    "self",
    "caches",
    "fetch",
    "Response",
    readFileSync("public/sw.js", "utf8"),
  ) as (...args: unknown[]) => void;
  run(
    scope,
    { match: cache.match, open: () => Promise.resolve(cache) },
    (input: string | { url: string }) => network(pathOf(input)),
    // Node の Response.redirect は、ブラウザと違って相対 URL を受け付けない。
    class extends Response {
      static redirect(path: string, status: number) {
        return new Response(null, { status, headers: { Location: path } });
      }
    },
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

describe("ほかのアプリからの共有", () => {
  const share = (files: unknown[]) =>
    send("/share-target", {
      method: "POST",
      formData: () => Promise.resolve({ getAll: () => files }),
    });
  const take = () => {
    const postMessage = vi.fn<(message: { sharedFiles: File[] }) => void>();
    handlers.message({
      data: { type: "take-shared-files" },
      source: { postMessage },
    } as unknown as FetchEventLike);
    return postMessage.mock.calls[0][0].sharedFiles;
  };

  it("ファイルをサーバーに送らず、次に開く画面へ一度だけ渡す", async () => {
    const file = new File(["a"], "録音.m4a");
    const response = await share([file, "文字列"]);
    expect([response?.status, response?.headers.get("Location")]).toEqual([
      303,
      "/?shared-files",
    ]);
    expect(take()).toEqual([file]);
    expect(take()).toEqual([]);
    expect(network).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });

  it("manifest の共有先は、Service Worker が受け取る先と同じ", () => {
    const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8")) as {
      share_target: { action: string; params: { files: { name: string }[] } };
    };
    expect(manifest.share_target.action).toBe("/share-target");
    expect(manifest.share_target.params.files[0].name).toBe("files");
  });
});

const open = (path: string) => send(path, { mode: "navigate" });
const load = (path: string) => send(path, {});

async function send(
  path: string,
  options: { method?: string; mode?: string; formData?: () => Promise<unknown> },
) {
  let response: Promise<Response> | undefined;
  const work: Promise<unknown>[] = [];
  handlers.fetch({
    request: {
      url: new URL(path, ORIGIN).href,
      method: options.method ?? "GET",
      mode: options.mode ?? "cors",
      ...(options.formData ? { formData: options.formData } : {}),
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
