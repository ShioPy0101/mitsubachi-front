import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import type { CurrentUser } from "../api/schemas";
import { AuthContext } from "../auth/AuthContext";
import { ToastProvider } from "../components/ToastProvider";
import { TagsPage } from "./TagsPage";

vi.mock("../api/client", async (original) => ({
  ...(await original<typeof import("../api/client")>()),
  apiRequest: vi.fn(),
}));

let total: number;
const user = (role: "member" | "organization_admin"): CurrentUser => ({
  id: 1,
  email: "member@example.test",
  role: "member",
  suspended: false,
  organization: null,
  memberships: [{ organization: { id: 1, name: "組織" }, role, status: "active" }],
});

function Location() {
  const { pathname, search } = useLocation();
  return (
    <output data-testid="location">{pathname + decodeURIComponent(search)}</output>
  );
}

function openTags(role: "member" | "organization_admin") {
  render(
    <AuthContext.Provider
      value={{
        user: user(role),
        status: "authenticated",
        error: null,
        isLoading: false,
        isAuthenticated: true,
        retryAuthCheck: vi.fn(),
      }}
    >
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <ToastProvider>
          <MemoryRouter initialEntries={["/organizations/1/tags"]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/tags"
                element={<TagsPage />}
              />
              <Route path="*" element={<Location />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </AuthContext.Provider>,
  );
}

const lists = () =>
  vi
    .mocked(apiRequest)
    .mock.calls.filter(([, options]) => !options?.method)
    .map(([path]) =>
      Object.fromEntries(new URL(path, "http://localhost").searchParams),
    );

beforeEach(() => {
  vi.clearAllMocks();
  total = 60;
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.open = false;
  });
  vi.mocked(apiRequest).mockImplementation((path, options) => {
    if (options?.method === "PATCH")
      return Promise.reject(new Error("同じ名前のタグがあります"));
    if (options?.method) return Promise.resolve(undefined as never);
    const page = Number(new URL(path, "http://localhost").searchParams.get("page"));
    return Promise.resolve({
      data: total ? [{ id: 12, name: "京阪本線", file_count: 3 }] : [],
      meta: { current_page: page, per_page: 50, total_pages: 2, total_count: total },
    } as never);
  });
});

it("タグとファイル数を並べ、選ぶとタグ検索へ移る", async () => {
  openTags("member");
  const link = await screen.findByRole("link", { name: "京阪本線" });
  expect(screen.getByText("3件")).toBeInTheDocument();
  fireEvent.click(link);
  expect(screen.getByTestId("location")).toHaveTextContent(
    "/organizations/1/drive?target=tag&tag_id=12&q=京阪本線&scope=organization",
  );
});

it("名前で絞り込むと1ページ目から探し直す", async () => {
  openTags("member");
  fireEvent.click(await screen.findByRole("button", { name: /次へ/ }));
  await waitFor(() => expect(lists().at(-1)).toMatchObject({ page: "2" }));
  fireEvent.change(screen.getByLabelText("タグ名で絞り込む"), {
    target: { value: " 京阪 " },
  });
  await waitFor(() => expect(lists().at(-1)).toMatchObject({ q: "京阪", page: "1" }));
});

it("メンバーには改名と削除を出さず、誰にも新規作成を出さない", async () => {
  openTags("member");
  await screen.findByRole("link", { name: "京阪本線" });
  expect(screen.queryByRole("button", { name: /変更|削除|作成|追加/ })).toBeNull();
});

it("組織の管理者は改名と削除ができ、失敗の理由を画面で確かめられる", async () => {
  openTags("organization_admin");
  expect(
    await screen.findByRole("button", { name: "京阪本線の名前を変更" }),
  ).toBeEnabled();
  expect(screen.queryByRole("button", { name: /作成|追加/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "京阪本線の名前を変更" }));
  const rename = await screen.findByRole("dialog", { name: "タグの名前を変更" });
  fireEvent.change(within(rename).getByLabelText("名前"), {
    target: { value: "車内放送" },
  });
  fireEvent.click(within(rename).getByRole("button", { name: "変更" }));
  expect(await within(rename).findByRole("alert")).toHaveTextContent(
    "同じ名前のタグがあります",
  );
  fireEvent.click(within(rename).getByRole("button", { name: "キャンセル" }));

  fireEvent.click(screen.getByRole("button", { name: "京阪本線を削除" }));
  const remove = await screen.findByRole("dialog", { name: "タグを削除" });
  expect(remove).toHaveTextContent("3件のファイルから外れます");
  fireEvent.click(within(remove).getByRole("button", { name: "削除" }));
  await waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith("/api/v1/organizations/1/tags/12", {
      method: "DELETE",
    }),
  );
});

it("タグが無ければ、その旨を表示する", async () => {
  total = 0;
  openTags("member");
  expect(await screen.findByText("タグはまだありません。")).toBeInTheDocument();
});
