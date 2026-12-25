import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { ToastProvider } from "../components/ToastProvider";
import { DrivePage } from "../drive/DrivePage";

vi.mock("../api/client", async (original) => ({
  ...(await original<typeof import("../api/client")>()),
  apiRequest: vi.fn(),
}));

const keihan = { id: 12, name: "京阪本線", source: "manual" };
const onboard = { id: 13, name: "車内放送", source: "manual" };
const file = (id: number, name: string, extra = {}) => ({
  id,
  parent_id: null,
  name,
  item_type: "file",
  extension: "pdf",
  content_type: "application/pdf",
  tags: [],
  ...extra,
});
const meta = (page: number, pages: number, total: number) => ({
  current_page: page,
  per_page: 50,
  total_pages: pages,
  total_count: total,
});

let listed: object[];

function respond(path: string): unknown {
  const url = new URL(path, "http://localhost");
  const page = Number(url.searchParams.get("page") ?? 1);
  if (url.pathname.endsWith("/audio_preferences"))
    return { data: { enabled: false, audio_organizing: null, limits: null } };
  if (url.pathname.endsWith("/tags")) {
    const query = url.searchParams.get("q") ?? "";
    const data = [keihan, onboard, { id: 14, name: "会議" }]
      .filter(({ name }) => name.includes(query))
      .map(({ id, name }) => ({ id, name, file_count: id }));
    return { data, meta: meta(1, 1, data.length) };
  }
  if (url.pathname.endsWith("/drive_items/search"))
    return url.searchParams.get("target") === "tag"
      ? { data: [file(100 + page, `タグの結果${page}`)], meta: meta(page, 2, 51) }
      : { data: [file(9, "名前の結果")], meta: meta(1, 1, 1) };
  if (url.pathname.endsWith("/bulk_update_tags")) return { message: "ok" };
  if (url.pathname.endsWith("/drive_items")) return listed;
  if (/\/drive_items\/\d+$/.test(url.pathname))
    return { id: 5, parent_id: null, name: "素材", item_type: "directory" };
  throw new Error(`Unexpected request: ${path}`);
}

const requests = (suffix: string) =>
  vi
    .mocked(apiRequest)
    .mock.calls.map(([path]) => new URL(path, "http://localhost"))
    .filter(({ pathname }) => pathname.endsWith(suffix))
    .map(({ searchParams }) => Object.fromEntries(searchParams));

const auth: AuthContextValue = {
  user: null,
  status: "authenticated",
  error: null,
  isLoading: false,
  isAuthenticated: true,
  retryAuthCheck: () => undefined,
};
const drive = "/organizations/1/drive";

function openDrive(entry: string) {
  const router = createMemoryRouter(
    [drive, `${drive}/folder/:folderId`].map((path) => ({
      path: path.replace("/1/", "/:organizationId/"),
      element: <DrivePage />,
    })),
    { initialEntries: [entry] },
  );
  render(
    <AuthContext.Provider value={auth}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </AuthContext.Provider>,
  );
  return router;
}
const params = (router: ReturnType<typeof openDrive>) =>
  Object.fromEntries(new URLSearchParams(router.state.location.search));
// 検索欄のデバウンス（350ms）が URL を書き換え終わるまで待つ。
const settle = () =>
  act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 450));
  });

beforeEach(() => {
  vi.clearAllMocks();
  listed = [
    file(1, "放送", {
      tags: [keihan, onboard, { id: 14, name: "会議", source: "manual" }],
    }),
    file(2, "議事録", { tags: [onboard] }),
    { id: 3, parent_id: null, name: "フォルダー", item_type: "directory", tags: [] },
  ];
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.open = false;
  });
  vi.mocked(apiRequest).mockImplementation((path) =>
    Promise.resolve().then(() => respond(path) as never),
  );
});

it("一覧のタグを選ぶと、入力待ちなしでそのタグだけを組織全体から検索する", async () => {
  const router = openDrive(`${drive}/folder/5`);
  const row = (await screen.findByText("放送.pdf")).closest("tr")!;
  // 3つ目は件数にまとめる。
  expect(within(row).getByText("ほか1件のタグ")).toBeInTheDocument();
  fireEvent.click(within(row).getByRole("button", { name: "タグ「京阪本線」で検索" }));

  const expected = {
    target: "tag",
    tag_id: "12",
    q: "京阪本線",
    scope: "organization",
  };
  expect(router.state.location.pathname).toBe(`${drive}/folder/5`);
  expect(params(router)).toEqual(expected);
  expect(await screen.findByText("タグの結果1.pdf")).toBeInTheDocument();
  expect(screen.getByLabelText("検索対象")).toHaveValue("tag");
  expect(screen.getByLabelText("タグを検索")).toHaveValue("京阪本線");
  expect(requests("/search")).toEqual([{ ...expected, page: "1", per_page: "50" }]);
  await settle();
  expect(params(router)).toEqual(expected);
});

it("入力の途中でタグを選んでも、後から書き戻された入力でタグの指定を失わない", async () => {
  const router = openDrive(`${drive}?q=京阪本線`);
  await screen.findByText("名前の結果.pdf");
  fireEvent.change(screen.getByLabelText("検索対象"), { target: { value: "tag" } });
  fireEvent.change(screen.getByLabelText("タグを検索"), {
    target: { value: "京阪本線あ" },
  });
  fireEvent.click(await screen.findByRole("button", { name: "京阪本線（12件）" }));
  await settle();
  expect(params(router).tag_id).toBe("12");
  expect(screen.getByLabelText("タグを検索")).toHaveValue("京阪本線");
});

it("タグ名を入力すると候補を出し、候補を選ばなければ名前の部分一致で検索する", async () => {
  const router = openDrive(`${drive}?target=tag&q=京&scope=organization`);
  const suggestions = await screen.findByRole("group", { name: "タグの候補" });
  await waitFor(() =>
    expect(within(suggestions).getAllByRole("button")).toHaveLength(1),
  );
  await screen.findByText("タグの結果1.pdf");
  expect(requests("/search")[0]).toEqual({
    target: "tag",
    q: "京",
    scope: "organization",
    page: "1",
    per_page: "50",
  });
  fireEvent.click(
    within(suggestions).getByRole("button", { name: "京阪本線（12件）" }),
  );
  await waitFor(() => expect(requests("/search").at(-1)?.tag_id).toBe("12"));
  expect(screen.queryByRole("group", { name: "タグの候補" })).toBeNull();
  await act(() => router.navigate(-1));
  await settle();
  expect(params(router)).toEqual({ target: "tag", q: "京", scope: "organization" });
});

it("選んだタグの名前を書き換えるか検索対象を変えると、タグの指定を外す", async () => {
  const router = openDrive(
    `${drive}?target=tag&tag_id=12&q=京阪本線&scope=organization`,
  );
  await screen.findByText("タグの結果1.pdf");
  fireEvent.change(screen.getByLabelText("タグを検索"), { target: { value: "京阪" } });
  await waitFor(() =>
    expect(params(router)).toEqual({ target: "tag", q: "京阪", scope: "organization" }),
  );
  await act(() => router.navigate(`${drive}?target=tag&tag_id=12&q=京阪本線`));
  fireEvent.change(screen.getByLabelText("検索対象"), { target: { value: "files" } });
  expect(params(router)).toEqual({ q: "京阪本線" });
});

it("検索語の無い URL でも、タグの指定だけで検索し、検索範囲を変えられる", async () => {
  openDrive(`${drive}/folder/5?target=tag&tag_id=12`);
  expect(await screen.findByText("タグの結果1.pdf")).toBeInTheDocument();
  expect(requests("/search")[0]).toMatchObject({
    tag_id: "12",
    scope: "current",
    parent_id: "5",
  });
  fireEvent.change(screen.getByLabelText("検索範囲"), {
    target: { value: "organization" },
  });
  await waitFor(() => expect(requests("/search").at(-1)?.scope).toBe("organization"));
  await settle();
  expect(requests("/search").at(-1)?.tag_id).toBe("12");
});

it("タグ検索の続きのページを、同じ一覧に加える", async () => {
  openDrive(`${drive}?target=tag&tag_id=12&q=京阪本線&scope=organization`);
  fireEvent.click(
    await screen.findByRole("button", { name: "さらに表示（1 / 51件）" }),
  );
  expect(await screen.findByText("タグの結果2.pdf")).toBeInTheDocument();
  expect(screen.getByText("タグの結果1.pdf")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /さらに表示/ })).toBeNull();
});

it("複数のファイルのタグをまとめて変え、触れていないタグとフォルダーは送らない", async () => {
  openDrive(drive);
  for (const name of ["放送", "議事録", "フォルダー"])
    fireEvent.click(await screen.findByRole("checkbox", { name: `${name}を選択` }));
  fireEvent.click(screen.getByRole("button", { name: "タグ" }));
  const dialog = await screen.findByRole("dialog", { name: "タグを編集" });
  expect(within(dialog).getByText(/フォルダー1件には/)).toBeInTheDocument();
  const box = (name: RegExp) => within(dialog).findByRole("checkbox", { name });
  expect(await box(/車内放送/)).toBeChecked();
  expect(await box(/京阪本線/)).toBePartiallyChecked();
  fireEvent.click(await box(/車内放送/));
  fireEvent.click(await box(/会議/));
  fireEvent.click(within(dialog).getByRole("button", { name: "保存" }));
  await waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(
      "/api/v1/organizations/1/drive_items/bulk_update_tags",
      {
        method: "POST",
        body: { drive_item_ids: [1, 2], add_tag_ids: [14], remove_tag_ids: [13] },
      },
    ),
  );
  await waitFor(() => expect(dialog).not.toHaveAttribute("open"));
});

it("AI が付けたタグを、手動のタグと読み分けられる", async () => {
  listed = [file(1, "放送", { tags: [{ ...keihan, source: "automatic" }, onboard] })];
  openDrive(drive);
  expect(
    await screen.findByRole("button", {
      name: "タグ「京阪本線」で検索（AIが付けたタグ）",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "タグ「車内放送」で検索" }),
  ).toBeInTheDocument();
});

it("タグの横の余白を押すとファイルを開き、タグを押したときは開かない", async () => {
  const router = openDrive(drive);
  const chip = (
    await screen.findAllByRole("button", { name: /タグ「京阪本線」で検索/ })
  )[0];
  const press = (target: Element) => {
    fireEvent.pointerDown(target, { clientX: 10, clientY: 10 });
    fireEvent.pointerUp(target, { clientX: 10, clientY: 10 });
  };
  press(chip);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  press(chip.parentElement!);
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  expect(params(router)).toEqual({});
});

it("フォルダーだけを選んだときは、タグを変えられない", async () => {
  openDrive(drive);
  fireEvent.click(await screen.findByRole("checkbox", { name: "フォルダーを選択" }));
  expect(screen.getByRole("button", { name: "タグ" })).toBeDisabled();
});
