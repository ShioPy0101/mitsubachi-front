// オフラインでもアプリの画面を開けるようにする Service Worker。
// API の応答には一切関与しない。権限を確かめずに、ほかの利用者の情報を見せないため。

const CACHE = "mitsubachi-app";
const SHELL = "/index.html";
// 画面を開くのに要る小さなファイルだけを残す。音声認識の WASM（約33MB）は入れない。
const CACHEABLE_ASSET = /^\/assets\/[^/]+\.(?:js|css|webp|png|svg|woff2)$/;
const MAX_ASSETS = 60;

self.addEventListener("install", (event) => {
  // すぐに切り替えても、開いている画面は再読み込みしない。キャッシュも版で分けていないので、
  // 前の版の画面が使うファイルは残り、進行中のアップロードや変換は続く。
  self.skipWaiting();
  event.waitUntil(
    fetch(SHELL, { cache: "no-store" })
      .then((response) => saveShell(response))
      // 保存できなくても登録は終える。次に画面を開いたときに保存する。
      .catch(() => undefined),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(openPage(event));
  } else if (CACHEABLE_ASSET.test(url.pathname)) {
    event.respondWith(loadAsset(event));
  }
  // それ以外は素通しする。更新の確認（recovery.ts の hasNewVersion）に古い画面を返さないため。
});

// 素材・組織・利用者の名前はロック画面にも出てしまうので、サーバーからも届かない。
const AI_OUTCOMES = {
  completed: "完了しました。",
  completed_with_errors: "一部の音声を処理できませんでした。",
  failed: "処理に失敗しました。",
};

self.addEventListener("push", (event) => {
  const message = readMessage(event.data);
  event.waitUntil(
    self.registration.showNotification("AI素材整理", {
      body: AI_OUTCOMES[message.outcome] ?? "処理が終わりました。",
      icon: "/icons/app-192.png",
      // やり直した処理の知らせは、前の知らせを置き換えて、もう一度鳴らす。
      ...(message.tag ? { tag: message.tag, renotify: true } : {}),
      data: { path: message.path },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openResult(event.notification.data?.path));
});

// 中身を読めなくても、必ず通知を出す。出さないと、ブラウザが通知の登録を取り消すことがある。
function readMessage(data) {
  try {
    return data?.json() ?? {};
  } catch {
    return {};
  }
}

/** 開いている画面があれば、再読み込みせずにその中で移動する。進行中の処理があれば、画面の側が移動を見送る。 */
async function openResult(path) {
  const target =
    typeof path === "string" && path.startsWith("/organizations/") ? path : "/";
  const pages = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  // 外部共有の画面は、ログインしていない相手に見せていることがあるので使わない。
  const page = pages.find(({ url }) => !new URL(url).pathname.startsWith("/share/"));
  if (!page) return self.clients.openWindow(target);
  page.postMessage({ type: "open-result", path: target });
  await page.focus();
}

/** 常にサーバーを優先する。停止中の 503 の案内も、サーバーの応答のまま見せる。 */
async function openPage(event) {
  try {
    const response = await fetch(event.request);
    event.waitUntil(saveShell(response.clone()).catch(() => undefined));
    return response;
  } catch (error) {
    const shell = await caches.match(SHELL).catch(() => undefined);
    if (shell) return shell;
    throw error;
  }
}

async function loadAsset(event) {
  const cached = await caches.match(event.request).catch(() => undefined);
  if (cached) return cached;
  const response = await fetch(event.request);
  if (isSavable(response)) {
    const copy = response.clone();
    event.waitUntil(
      caches
        .open(CACHE)
        .then((cache) => cache.put(event.request, copy))
        .catch(() => undefined),
    );
  }
  return response;
}

/**
 * どの URL でも同じ index.html が返るので、決まった名前で1つだけ保存する。
 * 開いた URL をキーにすると、ログインや招待のリンクに含まれるトークンが端末に残る。
 */
async function saveShell(response) {
  if (!isSavable(response) || response.redirected) return;
  if (!response.headers.get("Content-Type")?.includes("text/html")) return;
  const html = await response.text();
  if (!html.includes('id="root"')) return;

  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(
    ([, path]) => path,
  );
  const cache = await caches.open(CACHE);
  // 先にファイルをそろえる。途中で失敗したら、前の版の組み合わせのまま開けるようにする。
  await Promise.all(
    assets.map(async (path) => {
      if (!(await cache.match(path))) await cache.add(path);
    }),
  );
  await cache.put(
    SHELL,
    new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
  );
  await pruneAssets(cache, assets);
}

/** 古い順に消す。今の画面に要るファイルは残す。 */
async function pruneAssets(cache, current) {
  const stored = (await cache.keys()).filter(
    ({ url }) => new URL(url).pathname !== SHELL,
  );
  const removable = stored.filter(
    ({ url }) => !current.includes(new URL(url).pathname),
  );
  const excess = Math.max(0, stored.length - MAX_ASSETS);
  await Promise.all(removable.slice(0, excess).map((request) => cache.delete(request)));
}

function isSavable(response) {
  return response.ok && response.type === "basic";
}
