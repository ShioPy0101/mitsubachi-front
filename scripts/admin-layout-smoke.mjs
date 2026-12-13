import assert from "node:assert/strict";
import console from "node:console";
import { setTimeout } from "node:timers/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium, request } from "playwright";

const origin = "http://127.0.0.1:3000";
const email = "devkit-ai-system-admin@example.test";
const artifacts = await mkdtemp(join(tmpdir(), "mitsubachi-admin-layout-"));
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH,
});
const mail = await request.newContext({ baseURL: "http://127.0.0.1:8025" });

async function inbox() {
  const search = await mail.get("/api/v1/search", { params: { query: `to:${email}` } });
  assert.equal(search.status(), 200, "Mailpit search failed");
  return (await search.json()).messages ?? [];
}

async function signIn(page) {
  const existing = new Set((await inbox()).map(({ ID }) => ID));
  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill(email);
  await page.getByRole("button", { name: "メールを送信" }).click();

  let delivered;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    delivered = (await inbox()).find(({ ID }) => !existing.has(ID));
    if (delivered) break;
    await setTimeout(300);
  }
  assert(
    delivered,
    "No login email in Mailpit. Run lx ai system-admin for this DevKit.",
  );
  const response = await mail.get(`/api/v1/message/${delivered.ID}`);
  assert.equal(response.status(), 200);
  const { Text, HTML } = await response.json();
  const link = [Text, HTML]
    .filter(Boolean)
    .map((body) => body.match(/https?:\/\/[^\s"<>]+\/auth\/verify\?token=[\w-]+/)?.[0])
    .find(Boolean);
  assert(link, "Mailpit message did not contain a development login link");
  assert.equal(new URL(link).origin, origin);
  await page.goto(link);
  await page.getByRole("link", { name: "システム管理", exact: true }).waitFor();
}

async function measureTable(table) {
  return table.evaluate((element) => {
    const header = Array.from(element.querySelectorAll("thead tr:first-child th"));
    const firstRow = Array.from(element.querySelectorAll("tbody tr:first-child td"));
    const widths = header.map((cell) => cell.getBoundingClientRect().width);
    return {
      widths,
      aligned: header.every((cell, index) => {
        const data = firstRow[index];
        return (
          !data ||
          Math.abs(
            cell.getBoundingClientRect().width - data.getBoundingClientRect().width,
          ) < 1
        );
      }),
    };
  });
}

try {
  const page = await browser.newPage({ baseURL: origin });
  page.setDefaultTimeout(9000);
  await signIn(page);
  await page.goto("/system-admin/organizations");
  const orgLink = page.getByRole("link", {
    name: "DevKit AI / system-admin",
    exact: true,
  });
  const organizationDetail = await orgLink.getAttribute("href");
  assert(organizationDetail, "Cannot find the seeded administrator's organization");
  const organizationId = organizationDetail.split("/").at(-1);
  await page.goto("/system-admin/users");
  const userDetail = await page
    .locator('main a[href^="/system-admin/users/"]')
    .first()
    .getAttribute("href");

  const routes = {
    organizations: "/system-admin/organizations",
    "organization-detail": organizationDetail,
    users: "/system-admin/users",
    "user-detail": userDetail,
    memberships: `${organizationDetail}/members`,
    files: "/system-admin/drive-items",
    operations: "/system-admin/operation-logs",
    "file-access": "/system-admin/file-access-logs",
    "ai-audit": "/system-admin/ai-audit-logs",
    events: "/system-admin/system-events",
    "organization-management": `/organization-management/organizations/${organizationId}`,
    drive: `/organizations/${organizationId}/drive`,
  };

  const listRoutes = new Set([
    "organizations",
    "users",
    "memberships",
    "files",
    "operations",
    "file-access",
    "ai-audit",
    "events",
  ]);
  for (const width of [1440, 768, 360]) {
    await page.setViewportSize({ width, height: 950 });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(
        (mode) => globalThis.localStorage.setItem("mitsubachi.colorMode", mode),
        theme,
      );
      for (const [name, url] of Object.entries(routes)) {
        assert(url, `Missing URL for ${name}`);
        await page.goto(url);
        await page.locator("main").waitFor();
        await page.locator("main h1, main h2").first().waitFor();
        const table = page.locator("main .admin-table").first();
        if (listRoutes.has(name)) {
          const empty = page.getByText("条件に一致する項目はありません。", {
            exact: true,
          });
          await table.or(empty).first().waitFor();
        }
        if (name === "organizations") {
          await table.locator("tbody tr").first().waitFor();
        }
        assert.equal(
          await page.locator('main [role="alert"]').count(),
          0,
          `${name}: a page error is displayed`,
        );

        const hasOverflow = await page.evaluate(
          () => globalThis.document.documentElement.scrollWidth > globalThis.innerWidth,
        );
        assert.equal(
          hasOverflow,
          false,
          `${name}: page overflow at ${width}px in ${theme}`,
        );
        if (await table.count()) {
          const { widths, aligned } = await measureTable(table);
          assert(aligned, `${name}: header and body columns do not align`);
          if (name === "organizations") {
            assert(
              widths[0] > widths[1] * 2,
              "The organization name must have significantly more space than its ID.",
            );
            const viewer = table.locator("..");
            if (width === 360) {
              const scrolls = await viewer.evaluate(
                (element) => element.scrollWidth > element.clientWidth,
              );
              assert(
                scrolls,
                "A narrow organization table must scroll within its viewport",
              );
            }
            console.log(
              `${width}px ${theme} organization columns: ${widths.map(Math.round).join(", ")}`,
            );
          }
        }

        if (name === "organization-detail") {
          const box = await page
            .getByRole("checkbox", { name: "この組織でAI素材整理を許可する" })
            .boundingBox();
          assert(
            box && box.width >= 16 && box.width <= 24 && box.height <= 24,
            "Checkbox dimensions are inconsistent",
          );
        }
        if (
          [
            "organizations",
            "organization-detail",
            "users",
            "memberships",
            "organization-management",
            "drive",
          ].includes(name)
        ) {
          await page.screenshot({
            path: join(artifacts, `${name}-${width}-${theme}.png`),
            fullPage: true,
          });
        }
      }
    }
  }
  console.log(
    `Layout verified across 12 routes, three widths, and two themes. Screenshots: ${artifacts}`,
  );
} catch (error) {
  // Browser diagnostics can include the one-time login URL.
  console.error(
    String(error)
      .split("\n")[0]
      .replace(/token=[^\s&]+/g, "token=[REDACTED]"),
  );
  process.exitCode = 1;
} finally {
  await mail.dispose();
  await browser.close();
}
