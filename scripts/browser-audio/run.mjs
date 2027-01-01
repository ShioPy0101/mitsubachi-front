// 使い方: node scripts/browser-audio/run.mjs <chromium|firefox|webkit|safari>
// safari は macOS の実物の Safari を safaridriver で動かす。ほかは Playwright のブラウザを使う。
import { spawn } from "node:child_process";
import console from "node:console";
import { createReadStream } from "node:fs";
import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import * as playwright from "playwright";
import { build } from "vite";

const { fetch } = globalThis;
const target = process.argv[2] ?? "chromium";
const here = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../..", import.meta.url));
const port = 4179;
const origin = `http://127.0.0.1:${port}`;
const deadline = Date.now() + 10 * 60_000;

const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
};

async function serve(directory) {
  const server = createServer((request, response) => {
    const path = normalize(new URL(request.url, origin).pathname);
    // 文字起こしが素材を取得する API の代わり。
    const file = path.endsWith("/drive_items/2/stream")
      ? join(here, "fixtures/tone-44100-16bit.flac")
      : path.startsWith("/fixtures/")
        ? join(here, path)
        : join(directory, path === "/" ? "scripts/browser-audio/index.html" : path);
    const stream = createReadStream(file);
    stream.on("error", () => response.writeHead(404).end());
    stream.on("open", () => {
      response.writeHead(200, {
        "Content-Type": types[extname(file)] ?? "application/octet-stream",
        // mitsubachi-infra の frontend_content_security_policy のうち、変換に関わる制限。
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob:",
      });
      stream.pipe(response);
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return server;
}

async function poll(read) {
  while (Date.now() < deadline) {
    const report = await read();
    if (report) return report;
    await setTimeout(500);
  }
  throw new Error("結果が時間内に返りませんでした。");
}

async function runPlaywright(name) {
  const browser = await playwright[name].launch({
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
  });
  try {
    const page = await browser.newPage();
    page.on("pageerror", (error) => console.error("pageerror:", error.message));
    await page.goto(origin);
    const report = await poll(() => page.evaluate("window.browserAudioReport"));
    return { version: `${name} ${browser.version()}`, ...report };
  } finally {
    await browser.close();
  }
}

async function runSafari() {
  const driver = spawn("safaridriver", ["-p", "4444"], { stdio: "inherit" });
  const send = async (method, path, body) => {
    const response = await fetch(`http://127.0.0.1:4444${path}`, {
      method,
      body: body && JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    });
    const { value } = await response.json();
    if (!response.ok) throw new Error(`safaridriver: ${JSON.stringify(value)}`);
    return value;
  };
  let session;
  try {
    for (let attempt = 0; !session; attempt += 1) {
      await setTimeout(1000);
      try {
        session = await send("POST", "/session", {
          capabilities: { alwaysMatch: { browserName: "safari" } },
        });
      } catch (error) {
        if (attempt >= 9) throw error;
      }
    }
    const path = `/session/${session.sessionId}`;
    await send("POST", `${path}/url`, { url: origin });
    const report = await poll(() =>
      send("POST", `${path}/execute/sync`, {
        script: "return window.browserAudioReport ?? null",
        args: [],
      }),
    );
    return { version: `Safari ${session.capabilities.browserVersion}`, ...report };
  } finally {
    if (session)
      await send("DELETE", `/session/${session.sessionId}`).catch(() => undefined);
    driver.kill();
  }
}

const directory = await mkdtemp(join(tmpdir(), "mitsubachi-browser-audio-"));
let server;
try {
  process.env.VITE_API_BASE_URL = origin;
  await build({
    root,
    logLevel: "warn",
    publicDir: false,
    build: {
      outDir: directory,
      emptyOutDir: true,
      rollupOptions: { input: join(here, "index.html") },
    },
  });
  server = await serve(directory);
  const report = target === "safari" ? await runSafari() : await runPlaywright(target);

  const labels = { passed: "✅ 成功", unsupported: "⚠️ 非対応", failed: "❌ 失敗" };
  const lines = [
    `### 音声のブラウザテスト: ${report.version}`,
    "",
    `AudioDecoder: ${report.audioDecoder ? "あり" : "なし"}（FLAC: ${report.flacDecoder}）`,
    "",
    "| 項目 | 区分 | 結果 | 詳細 |",
    "|---|---|---|---|",
    ...report.checks.map(
      ({ name, kind, outcome, detail }) =>
        `| ${name} | ${kind === "required" ? "必須" : "計測"} | ${labels[outcome]} | ${detail.replaceAll("|", "\\|").replaceAll("\n", " ")} |`,
    ),
    "",
    `<sub>${report.userAgent}</sub>`,
    "",
  ];
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join("\n"));
  if (report.checks.some(({ outcome }) => outcome === "failed")) process.exitCode = 1;
} finally {
  server?.close();
  server?.closeAllConnections();
  await rm(directory, { recursive: true, force: true });
}
