import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import { ToastProvider } from "../components/ToastProvider";
import { DrivePage } from "./DrivePage";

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

function respond(path: string): unknown {
  const url = new URL(path, "http://localhost");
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

function openDrive(...entries: string[]) {
  const router = createMemoryRouter(
    ["/drive", "/drive/folder/:folderId"].flatMap((path) => [
      { path, element: <DrivePage /> },
      { path: `/organizations/:organizationId${path}`, element: <DrivePage /> },
    ]),
    { initialEntries: entries },
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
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
  vi.mocked(apiRequest).mockImplementation(async (path) => respond(path));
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
