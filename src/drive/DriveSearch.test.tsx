import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import { ToastProvider } from "../components/ToastProvider";
import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { DrivePage } from "./DrivePage";
import { highlightParts, useInvalidateTranscripts } from "./transcriptSearch";

vi.mock("../api/client", async (original) => ({
  ...(await original<typeof import("../api/client")>()),
  apiRequest: vi.fn(),
}));

const meta = { current_page: 1, per_page: 50, total_pages: 1, total_count: 1 };
const file = (id: number, name: string, extra = {}) => ({
  id,
  parent_id: null,
  name,
  item_type: "file",
  extension: "mp3",
  content_type: "audio/mpeg",
  ...extra,
});

let aiEnabled = true;
const match = (startMs: number, text: string, precise = true) => ({
  start_ms: startMs,
  end_ms: startMs + 2_000,
  text,
  precise,
});
const manyMatches = Array.from({ length: 45 }, (_, index) =>
  match(index * 10_000, `${index}番目の渋谷`),
);

function respond(path: string): unknown {
  const url = new URL(path, "http://localhost");
  const page = Number(url.searchParams.get("page") ?? 1);
  if (url.pathname.endsWith("/audio_preferences"))
    return { data: { enabled: aiEnabled, audio_organizing: null, limits: null } };
  if (url.pathname.endsWith("/transcript_search"))
    return page === 1
      ? {
          data: [
            {
              file: file(71, "素材1", { parent_id: 5, parent_name: "山手線" }),
              match_count: 2,
              matches: [
                match(65_000, "次は渋谷、渋谷です。"),
                match(125_000, "渋谷を出ました。", false),
              ],
            },
            {
              file: file(72, "長い録音"),
              match_count: 45,
              matches: manyMatches.slice(0, 20),
            },
          ],
          meta: { current_page: 1, per_page: 20, total_pages: 2, total_count: 3 },
        }
      : {
          data: [
            {
              file: file(73, "続きの録音"),
              match_count: 1,
              matches: [match(0, "渋谷")],
            },
          ],
          meta: { current_page: 2, per_page: 20, total_pages: 2, total_count: 3 },
        };
  if (url.pathname.endsWith("/72/transcript_matches"))
    return {
      data: manyMatches.slice((page - 1) * 20, page * 20),
      meta: { current_page: page, per_page: 20, total_pages: 3, total_count: 45 },
    };
  if (url.pathname.endsWith("/drive_items/71")) return file(71, "素材1");
  if (url.pathname.endsWith("/audio_split_relations"))
    return {
      data: {
        source: { id: 90, name: "元音声.mp3", start_ms: 60_000, end_ms: 90_000 },
        runs: [],
        next_page: null,
      },
    };
  if (url.pathname.endsWith("/audio_transcripts")) return { data: [] };
  if (url.pathname.endsWith("/ai_analysis")) return { data: null };
  if (url.pathname.endsWith("/drive_items/search"))
    return { data: [file(9, `名前に${url.searchParams.get("q")}`)], meta };
  if (url.pathname.endsWith("/drive_items")) return [];
  if (/\/drive_items\/\d+$/.test(url.pathname))
    return { id: 5, parent_id: null, name: "素材", item_type: "directory" };
  throw new Error(`Unexpected request: ${path}`);
}

function requests(pathname: string) {
  return vi
    .mocked(apiRequest)
    .mock.calls.map(([path]) => new URL(path, "http://localhost"))
    .filter((url) => url.pathname.endsWith(pathname));
}

const auth: AuthContextValue = {
  user: null,
  status: "authenticated",
  error: null,
  isLoading: false,
  isAuthenticated: true,
  retryAuthCheck: () => undefined,
};

function openDrive(...entries: string[]) {
  const router = createMemoryRouter(
    ["/drive", "/drive/folder/:folderId"].flatMap((path) => [
      { path, element: <DrivePage /> },
      { path: `/organizations/:organizationId${path}`, element: <DrivePage /> },
    ]),
    { initialEntries: entries },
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

// デバウンス（350ms）が URL を書き換え終わるまで待つ。
const settle = () =>
  act(async () => {
    await new Promise((resolve) => window.setTimeout(resolve, 450));
  });

beforeEach(() => {
  vi.clearAllMocks();
  aiEnabled = true;
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal(
    this: HTMLDialogElement,
  ) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  });
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.mocked(apiRequest).mockImplementation((path) =>
    Promise.resolve().then(() => respond(path) as never),
  );
});

describe("検索条件と URL の同期", () => {
  const input = () => screen.getByPlaceholderText("ファイル名、拡張子、作成者名");

  it("戻る・進むで検索語と検索範囲を復元し、古い入力で上書きしない", async () => {
    const router = openDrive("/drive?q=alpha&scope=organization");
    await settle();
    await act(() => router.navigate("/drive?q=beta&scope=current"));
    await settle();
    expect(input()).toHaveValue("beta");

    await act(() => router.navigate(-1));
    await settle();
    expect(params(router)).toEqual({ q: "alpha", scope: "organization" });
    expect(input()).toHaveValue("alpha");
    expect(screen.getByLabelText("検索範囲")).toHaveValue("organization");
    expect(await screen.findByText("名前にalpha.mp3")).toBeInTheDocument();

    await act(() => router.navigate(1));
    await settle();
    expect(params(router)).toEqual({ q: "beta", scope: "current" });
    expect(input()).toHaveValue("beta");
  });

  it("入力して検索した後に戻り、進んでも、それぞれの検索語になる", async () => {
    const router = openDrive("/drive?q=alpha&scope=current");
    await settle();
    fireEvent.change(input(), { target: { value: "beta" } });
    fireEvent.submit(screen.getByRole("search"));
    await settle();
    expect(params(router)).toEqual({ q: "beta", scope: "current" });

    await act(() => router.navigate(-1));
    await settle();
    expect(input()).toHaveValue("alpha");
    await act(() => router.navigate(1));
    await settle();
    expect(input()).toHaveValue("beta");
    expect(params(router)).toEqual({ q: "beta", scope: "current" });
  });

  it("検索中に別のフォルダーへ移ると、検索を終えてフォルダーの中身を表示する", async () => {
    const router = openDrive("/drive?q=alpha&scope=organization");
    await settle();
    await act(() => router.navigate("/drive/folder/5"));
    await settle();
    expect(router.state.location.pathname).toBe("/drive/folder/5");
    expect(params(router)).toEqual({});
    expect(input()).toHaveValue("");
  });

  it("URL の検索語から検索し、入力は350ms後に履歴を増やさず URL に反映する", async () => {
    const router = openDrive("/drive?q=alpha&scope=organization");
    expect(await screen.findByText("名前にalpha.mp3")).toBeInTheDocument();
    fireEvent.change(input(), { target: { value: "be" } });
    fireEvent.change(input(), { target: { value: "beta" } });
    expect(params(router).q).toBe("alpha");
    await settle();
    expect(params(router)).toEqual({ q: "beta", scope: "organization" });
    expect(router.state.historyAction).toBe("REPLACE");
    await waitFor(() =>
      expect(
        requests("/drive_items/search").map((url) => url.searchParams.get("q")),
      ).toEqual(["alpha", "beta"]),
    );
  });

  it("日本語の変換中は検索せず、確定してから検索する", async () => {
    const router = openDrive("/drive");
    await settle();
    fireEvent.compositionStart(input());
    fireEvent.change(input(), { target: { value: "しぶや" } });
    await settle();
    expect(params(router)).toEqual({});
    fireEvent.change(input(), { target: { value: "渋谷" } });
    fireEvent.compositionEnd(input());
    await settle();
    expect(params(router)).toEqual({ q: "渋谷", scope: "current" });
    expect(requests("/drive_items/search")).toHaveLength(1);
  });

  it("検索を解除すると URL から検索語を消し、一覧に戻る", async () => {
    const router = openDrive("/drive?q=alpha&scope=current");
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "検索を解除" }));
    await settle();
    expect(params(router)).toEqual({});
    expect(await screen.findByText("このフォルダは空です。")).toBeInTheDocument();
  });
});

describe("文字起こしの検索", () => {
  const drive = "/organizations/13/drive";
  const search = `${drive}?q=渋谷&scope=organization&target=transcript`;

  it("検索対象を切り替えると、検索語と検索範囲を残して文字起こしを検索する", async () => {
    const router = openDrive(`${drive}/folder/5?q=渋谷&scope=current`);
    const target = await screen.findByLabelText("検索対象");
    expect(target).toHaveValue("files");
    expect(await screen.findByText("名前に渋谷.mp3")).toBeInTheDocument();

    fireEvent.change(target, { target: { value: "transcript" } });
    expect(await screen.findByText("素材1.mp3")).toBeInTheDocument();
    expect(screen.queryByText("名前に渋谷.mp3")).toBeNull();
    expect(params(router)).toEqual({
      q: "渋谷",
      scope: "current",
      target: "transcript",
    });
    expect(screen.getByPlaceholderText("文字起こしに含まれる言葉")).toHaveValue("渋谷");
    expect(Object.fromEntries(requests("/transcript_search")[0].searchParams)).toEqual({
      q: "渋谷",
      scope: "current",
      parent_id: "5",
      page: "1",
      per_page: "20",
    });
    expect(requests("/drive_items/search")).toHaveLength(1);

    await act(() => router.navigate(-1));
    await settle();
    expect(screen.getByLabelText("検索対象")).toHaveValue("files");
    expect(params(router)).toEqual({ q: "渋谷", scope: "current" });
  });

  it("再読み込みした URL から検索対象を復元し、ファイル名の検索は呼ばない", async () => {
    openDrive(search);
    expect(await screen.findByText("素材1.mp3")).toBeInTheDocument();
    expect(screen.getByLabelText("検索対象")).toHaveValue("transcript");
    expect(screen.getByText("3件のファイルで見つかりました")).toBeInTheDocument();
    expect(requests("/drive_items/search")).toHaveLength(0);
  });

  it("ファイルごとに所属フォルダー、強調した本文、再生位置を並べる", async () => {
    openDrive(search);
    const matches = await screen.findByRole("list", { name: "素材1.mp3の一致箇所" });
    expect(screen.getByRole("button", { name: "場所: 山手線" })).toBeInTheDocument();
    expect(within(matches).getAllByRole("listitem")).toHaveLength(2);
    expect(within(matches).getAllByText("渋谷", { selector: "mark" })).toHaveLength(3);
    expect(within(matches).getByRole("button", { name: "1:05から再生" })).toBeEnabled();
    expect(
      within(matches).getByRole("button", { name: "約2:05から再生" }),
    ).toBeEnabled();
  });

  it("該当箇所からプレビューを開閉しても、フォルダーと検索条件を失わない", async () => {
    const router = openDrive(
      `${drive}/folder/5?q=渋谷&scope=current&target=transcript`,
    );
    fireEvent.click(await screen.findByRole("button", { name: "1:05から再生" }));
    const conditions = { q: "渋谷", scope: "current", target: "transcript" };
    expect(params(router)).toEqual({
      ...conditions,
      audioPreview: "71",
      audioAt: "65000",
    });

    const audio = await screen.findByLabelText<HTMLAudioElement>("音声プレイヤー");
    Object.defineProperty(audio, "duration", { configurable: true, value: 90 });
    fireEvent.loadedMetadata(audio);
    expect(audio.currentTime).toBe(65);

    // 元音声へ移っても、背後の検索は残る。
    const source = await screen.findByRole("link", { name: /元音声を開く/ });
    const link = new URL(source.getAttribute("href")!, "http://localhost");
    expect(link.pathname).toBe(`${drive}/folder/5`);
    expect(Object.fromEntries(link.searchParams)).toEqual({
      ...conditions,
      audioPreview: "90",
      audioAt: "60000",
    });

    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    await settle();
    expect(router.state.location.pathname).toBe(`${drive}/folder/5`);
    expect(params(router)).toEqual(conditions);
    expect(screen.getByText("素材1.mp3")).toBeInTheDocument();
  });

  it("20件を超える一致箇所を、残りがなくなるまで表示する", async () => {
    openDrive(search);
    const matches = await screen.findByRole("list", { name: "長い録音.mp3の一致箇所" });
    const rows = () => within(matches).getAllByRole("listitem");
    expect(rows()).toHaveLength(20);
    fireEvent.click(
      screen.getByRole("button", { name: "長い録音.mp3の残り25件を表示" }),
    );
    await waitFor(() => expect(rows()).toHaveLength(40));
    fireEvent.click(
      screen.getByRole("button", { name: "長い録音.mp3の残り5件を表示" }),
    );
    await waitFor(() => expect(rows()).toHaveLength(45));
    expect(rows()[44]).toHaveTextContent("44番目の渋谷");
    expect(screen.queryByRole("button", { name: /長い録音.mp3の残り/ })).toBeNull();
  });

  it("ファイルの続きのページを読み、失敗しても読めている結果を残す", async () => {
    openDrive(search);
    const more = await screen.findByRole("button", { name: "さらにファイルを表示" });
    vi.mocked(apiRequest).mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(more);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "続きを取得できませんでした",
    );
    expect(screen.getByText("素材1.mp3")).toBeInTheDocument();
    fireEvent.click(more);
    expect(await screen.findByText("続きの録音.mp3")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "さらにファイルを表示" })).toBeNull();
  });

  it("本文を直した後は、検索結果と素材のプレビューを読み直す", () => {
    const client = new QueryClient();
    const keys = [
      ["drive-items", 13, "transcript-search", "files"],
      ["drive-item-audio-analysis", 13, 71],
      ["drive-items", 13, "list"],
      ["drive-items", 14, "transcript-search", "files"],
    ];
    keys.forEach((key) => client.setQueryData(key, {}));
    const { result } = renderHook(() => useInvalidateTranscripts(13), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    result.current();
    expect(keys.map((key) => client.getQueryState(key)?.isInvalidated)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("AI 機能が使えない組織では文字起こしだけを選択肢から除き、URL の指定があってもファイル名を検索する", async () => {
    aiEnabled = false;
    openDrive(search);
    expect(await screen.findByText("名前に渋谷.mp3")).toBeInTheDocument();
    const target = screen.getByLabelText("検索対象");
    expect(target).toHaveValue("files");
    expect(
      within(target)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["ファイル・フォルダー", "タグ"]);
    expect(requests("/transcript_search")).toHaveLength(0);
  });

  it.each([
    ["閲覧だけができる", false],
    ["操作もできる", true],
  ])(
    "解析結果を%s利用者に、ダウンロードは出し、編集は操作できるときだけ出す",
    async (_name, canOperate) => {
      const sentence = {
        id: 1,
        start_ms: 1000,
        end_ms: 2000,
        source_ranges: [[1000, 2000]],
        text: "次は渋谷です。",
        downloadable: true,
        revision: 0,
      };
      vi.mocked(apiRequest).mockImplementation((path) =>
        Promise.resolve().then(() => {
          if (path.endsWith("/audio_preferences"))
            return {
              data: {
                enabled: true,
                can_operate: canOperate,
                operation_blockers: canOperate ? [] : ["ai_disabled"],
                audio_organizing: null,
              },
            } as never;
          if (path.endsWith("/audio_transcripts"))
            return {
              data: [
                {
                  id: 3,
                  created_at: "2026-12-20",
                  duration_ms: 9000,
                  source_verified: true,
                  needs_retranscription: false,
                },
              ],
            } as never;
          if (path.includes("/spans?view=materials"))
            return {
              data: { materials: [], sentences: [sentence], next_page: null },
            } as never;
          return respond(path) as never;
        }),
      );
      openDrive("/organizations/13/drive?audioPreview=71");
      expect(await screen.findByText("次は渋谷です。")).toBeInTheDocument();
      expect(screen.getByLabelText("検索対象")).toHaveTextContent("文字起こし");
      expect(screen.getByRole("button", { name: "編集履歴" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "ダウンロード" })).toBeInTheDocument();
      expect(screen.queryAllByRole("button", { name: "編集" })).toHaveLength(
        canOperate ? 1 : 0,
      );
      expect(screen.queryAllByText(/AI機能が無効になっているため/)).toHaveLength(
        canOperate ? 0 : 1,
      );
    },
  );

  it("検索語の記号を正規表現として扱わず、大文字と小文字を区別せずに強調する", () => {
    expect(highlightParts("100%は1000ではない", "100%")).toEqual([
      { text: "100%", match: true },
      { text: "は1000ではない", match: false },
    ]);
    expect(highlightParts("Next Shibuya (JR)", "shibuya (")).toEqual([
      { text: "Next ", match: false },
      { text: "Shibuya (", match: true },
      { text: "JR)", match: false },
    ]);
  });
});
