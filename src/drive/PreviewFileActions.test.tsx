import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import { ApiError } from "../api/errors";
import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { ToastProvider } from "../components/ToastProvider";
import { downloadDriveItem } from "./api";
import { DrivePage } from "./DrivePage";

vi.mock("../api/client", async (original) => ({
  ...(await original<typeof import("../api/client")>()),
  apiRequest: vi.fn(),
}));
vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  downloadDriveItem: vi.fn(),
}));

const org = "/api/v1/organizations/13";
type Tag = { id: number; name: string; source: "manual" };
type StoredFile = {
  id: number;
  parent_id: number | null;
  name: string;
  tags: Tag[];
  [key: string]: unknown;
};
const audio = (id: number, name: string): StoredFile => ({
  id,
  parent_id: null,
  name,
  item_type: "file",
  extension: "mp3",
  content_type: "audio/mpeg",
  tags: [],
});

let files: StoredFile[];
let renameError: Error | null;
let moveError: Error | null;
let shareError: Error | null;
let transcripts: unknown[] = [];

type Body = Record<string, unknown>;
function respond(path: string, method = "GET", body: Body = {}): unknown {
  const { pathname, searchParams } = new URL(path, "http://localhost");
  const route = pathname.replace(org, "");
  const id = Number(/^\/drive_items\/(\d+)/.exec(route)?.[1]);
  const target = files.find((file) => file.id === id);
  if (route === "/audio_preferences")
    return { data: { enabled: false, audio_organizing: null, limits: null } };
  if (route === "/tags")
    return {
      data: [{ id: 5, name: "車内放送", file_count: 1 }],
      meta: { current_page: 1, per_page: 50, total_pages: 1, total_count: 1 },
    };
  if (route === "/drive_items/bulk_update_tags") {
    const ids = body.drive_item_ids as number[];
    files = files.map((file) =>
      ids.includes(file.id)
        ? { ...file, tags: [{ id: 5, name: "車内放送", source: "manual" }] }
        : file,
    );
    return { message: "ok" };
  }
  if (route.endsWith("/external_shares") && shareError) throw shareError;
  if (route === "/drive_items/bulk_move") {
    if (moveError) throw moveError;
    const ids = body.drive_item_ids as number[];
    files = files.map((file) =>
      ids.includes(file.id)
        ? { ...file, parent_id: body.parent_id as number | null }
        : file,
    );
    return { message: "ok" };
  }
  if (route.endsWith("/audio_split_relations"))
    return {
      data: {
        source:
          id === 71 ? { id: 90, name: "元音声", start_ms: 0, end_ms: 30_000 } : null,
        runs: [],
        next_page: null,
      },
    };
  if (route.endsWith("/audio_transcripts")) return { data: transcripts };
  if (route.includes("/audio_transcripts/"))
    return { data: { materials: [], next_page: null } };
  if (method === "PATCH" && target) {
    if (renameError) throw renameError;
    files = files.map((file) =>
      file.id === id ? { ...file, name: body.name as string } : file,
    );
    return files.find((file) => file.id === id);
  }
  if (route === "/drive_items") {
    const parent = searchParams.get("parent_id");
    return [
      ...(parent
        ? []
        : [{ id: 8, parent_id: null, name: "保管", item_type: "directory" }]),
      ...files.filter((file) => file.parent_id === (parent ? Number(parent) : null)),
    ];
  }
  if (route === "/drive_items/8")
    return {
      id: 8,
      parent_id: null,
      name: "保管",
      item_type: "directory",
      breadcrumbs: [
        { id: null, name: "ドライブ" },
        { id: 8, name: "保管" },
      ],
    };
  if (target) return target;
  throw new Error(`Unexpected request: ${method} ${path}`);
}

const sent = (suffix: string) =>
  vi
    .mocked(apiRequest)
    .mock.calls.filter(([path, init]) => path.endsWith(suffix) && init?.method)
    .map(([, init]) => init!.body);

function openDrive(entry: string) {
  const auth = {
    user: null,
    status: "authenticated",
    isAuthenticated: true,
  } as unknown as AuthContextValue;
  const router = createMemoryRouter(
    ["/drive", "/organizations/:organizationId/drive"].map((path) => ({
      path,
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
}

const button = (dialog: HTMLElement, name: string) =>
  within(dialog).getByRole("button", { name });

beforeEach(() => {
  files = [audio(71, "分割素材"), audio(90, "元音声")];
  renameError = null;
  moveError = null;
  shareError = null;
  transcripts = [];
  vi.mocked(downloadDriveItem).mockReset().mockResolvedValue(undefined);
  vi.mocked(apiRequest)
    .mockReset()
    .mockImplementation((path, init) =>
      Promise.resolve().then(
        () => respond(path, init?.method, init?.body as Body) as never,
      ),
    );
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

// 一覧から開くと開いた時点のファイルを、URL から開くと取得した詳細を表示する。更新の経路が違うので両方を確かめる。
describe.each([
  { kind: "一覧から開いた分割素材", id: 71, name: "分割素材", linked: false },
  { kind: "一覧から開いた元音声", id: 90, name: "元音声", linked: false },
  { kind: "リンクで開いた分割素材", id: 71, name: "分割素材", linked: true },
  { kind: "リンクで開いた元音声", id: 90, name: "元音声", linked: true },
])("$kindのプレビュー", ({ id, name, linked }) => {
  async function openPreview() {
    openDrive(`/organizations/13/drive${linked ? `?audioPreview=${id}` : ""}`);
    if (!linked)
      fireEvent.keyDown(
        await screen.findByRole("button", { name: `${name}.mp3を開く` }),
        { key: "Enter" },
      );
    return screen.findByRole("dialog", { name });
  }

  it("すべての操作を、音声より前に直接並べる", async () => {
    const dialog = await openPreview();
    const group = await within(dialog).findByRole("group", { name: "ファイルの操作" });
    expect(
      within(group)
        .getAllByRole("button")
        .map(({ textContent }) => textContent),
    ).toEqual(["ダウンロード", "移動", "外部公開", "タグを編集", "名前を変更"]);
    expect(within(dialog).getAllByRole("button", { name: "タグを編集" })).toHaveLength(
      1,
    );
    expect(
      group.compareDocumentPosition(within(dialog).getByLabelText("音声プレイヤー")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("ファイル全体をダウンロードする", async () => {
    const dialog = await openPreview();
    await waitFor(() =>
      expect(button(dialog, "ファイル全体をダウンロード")).toBeEnabled(),
    );
    fireEvent.click(button(dialog, "ファイル全体をダウンロード"));
    await waitFor(() => expect(downloadDriveItem).toHaveBeenCalledWith(13, id));
  });

  it("名前を変えても閉じず、新しい名前を出す", async () => {
    const dialog = await openPreview();
    const player = within(dialog).getByLabelText("音声プレイヤー");
    fireEvent.click(button(dialog, "名前を変更"));
    const form = await screen.findByRole("dialog", { name: "名前を変更" });
    expect(within(form).getByLabelText("名前")).toHaveValue(name);
    fireEvent.change(within(form).getByLabelText("名前"), {
      target: { value: "新しい名前" },
    });
    fireEvent.click(button(form, "変更"));

    expect(await screen.findByRole("dialog", { name: "新しい名前" })).toBe(dialog);
    await waitFor(() => expect(form).not.toHaveAttribute("open"));
    expect(sent(`/drive_items/${id}`)).toEqual([{ name: "新しい名前" }]);
    // 再生中の音声を作り直さない。
    expect(within(dialog).getByLabelText("音声プレイヤー")).toBe(player);
    expect(await screen.findByText("新しい名前.mp3")).toBeInTheDocument();
  });

  it("タグを変えても閉じず、新しいタグを出す", async () => {
    const dialog = await openPreview();
    fireEvent.click(button(dialog, "タグを編集"));
    const form = await screen.findByRole("dialog", { name: "タグを編集" });
    fireEvent.click(await within(form).findByRole("checkbox", { name: "車内放送" }));
    fireEvent.click(button(form, "保存"));

    expect(
      await within(dialog).findByRole("button", { name: "タグ「車内放送」で検索" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(form).not.toHaveAttribute("open"));
    expect(dialog).toHaveAttribute("open");
  });

  it("移動した後もプレビューを続け、次の操作に新しい場所を使う", async () => {
    const dialog = await openPreview();
    fireEvent.click(button(dialog, "移動"));
    const form = await screen.findByRole("dialog", { name: "移動先を選択" });
    fireEvent.click(await within(form).findByRole("button", { name: "保管" }));
    await waitFor(() => expect(button(form, "ここに移動")).toBeEnabled());
    fireEvent.click(button(form, "ここに移動"));

    await waitFor(() => expect(form).not.toHaveAttribute("open"));
    expect(sent("/bulk_move")).toEqual([{ drive_item_ids: [id], parent_id: 8 }]);
    expect(dialog).toHaveAttribute("open");
    fireEvent.click(button(dialog, "移動"));
    expect(await within(form).findByText("現在と同じ場所です。")).toBeInTheDocument();
  });

  it("プレビューしているファイルだけを外部公開の対象にする", async () => {
    const dialog = await openPreview();
    fireEvent.click(button(dialog, "外部公開"));
    const form = await screen.findByRole("dialog", { name: "外部公開リンクを作成" });
    expect(
      within(form)
        .getAllByRole("listitem")
        .map((row) => row.textContent),
    ).toEqual([`${name}.mp3`]);
    fireEvent.click(button(form, "閉じる"));
    expect(dialog).toHaveAttribute("open");
  });
});

it("解析結果のある音声では、上部のダウンロードから設定を開き、元の音声はそのまま受け取る", async () => {
  transcripts = [
    {
      id: 7,
      created_at: "2026-12-23",
      duration_ms: 120_000,
      source_verified: true,
      needs_retranscription: false,
    },
  ];
  openDrive("/organizations/13/drive?audioPreview=90");
  const dialog = await screen.findByRole("dialog", { name: "元音声" });
  // 解析結果の欄には、別のダウンロードを置かない。
  await within(dialog).findByRole("region", { name: "解析結果" });
  fireEvent.click(await within(dialog).findByRole("button", { name: "ダウンロード" }));
  expect(downloadDriveItem).not.toHaveBeenCalled();
  const settings = screen.getByRole("dialog", { name: "ダウンロード" });
  expect(within(settings).getByRole("radio", { name: /元の音声/ })).toBeChecked();
  fireEvent.click(button(settings, "ダウンロード"));
  await waitFor(() => expect(downloadDriveItem).toHaveBeenCalledWith(13, 90));
  await waitFor(() => expect(settings).not.toHaveAttribute("open"));
  expect(dialog).toHaveAttribute("open");
});

it("名前が重複したら、入力した名前を残してダイアログの中で知らせる", async () => {
  renameError = new ApiError(409, "同じ名前のファイルがあります", [], "duplicate_name");
  openDrive("/organizations/13/drive?audioPreview=71");
  const dialog = await screen.findByRole("dialog", { name: "分割素材" });
  fireEvent.click(button(dialog, "名前を変更"));
  const form = await screen.findByRole("dialog", { name: "名前を変更" });
  fireEvent.change(within(form).getByLabelText("名前"), {
    target: { value: "元音声" },
  });
  fireEvent.click(button(form, "変更"));
  expect(
    await within(form).findByText("同じ名前のファイルがあります"),
  ).toBeInTheDocument();
  expect(within(form).getByLabelText("名前")).toHaveValue("元音声");
  expect(dialog).toHaveAccessibleName("分割素材");
});

it("ダウンロード中は重ねて始めず、失敗をプレビューの中で伝える", async () => {
  let reject: (error: Error) => void = () => {};
  vi.mocked(downloadDriveItem).mockReturnValue(
    new Promise((_resolve, fail) => (reject = fail)),
  );
  openDrive("/organizations/13/drive?audioPreview=71");
  const dialog = await screen.findByRole("dialog", { name: "分割素材" });
  const download = button(dialog, "ファイル全体をダウンロード");
  await waitFor(() => expect(download).toBeEnabled());
  fireEvent.click(download);
  await waitFor(() => expect(download).toBeDisabled());
  reject(new ApiError(403, "ダウンロードする権限がありません"));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "ダウンロードする権限がありません",
  );
  expect(download).toBeEnabled();
});

describe("操作に失敗したとき", () => {
  // 失敗の理由は、開いているダイアログの中だけで伝える。背後のプレビューには重ねて出さない。
  async function expectFailure(
    preview: HTMLElement,
    form: HTMLElement,
    message: string,
  ) {
    expect(await within(form).findByRole("alert")).toHaveTextContent(message);
    expect(form).toHaveAttribute("open");
    expect(within(preview).queryByRole("alert")).not.toBeInTheDocument();
  }
  async function openLinked() {
    openDrive("/organizations/13/drive?audioPreview=71");
    return screen.findByRole("dialog", { name: "分割素材" });
  }

  it("移動先に同じ名前があることを移動先の選択で伝え、移動先を変えると消す", async () => {
    moveError = new ApiError(
      409,
      "移動先に同じ名前のファイルがあります",
      [],
      "name_conflict",
    );
    const preview = await openLinked();
    fireEvent.click(button(preview, "移動"));
    const form = await screen.findByRole("dialog", { name: "移動先を選択" });
    fireEvent.click(await within(form).findByRole("button", { name: "保管" }));
    await waitFor(() => expect(button(form, "ここに移動")).toBeEnabled());
    fireEvent.click(button(form, "ここに移動"));
    await expectFailure(preview, form, "移動先に同じ名前のファイルがあります");

    fireEvent.click(button(form, "ドライブへ"));
    expect(within(form).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("一覧から移動したときも、移動先の選択で伝える", async () => {
    moveError = new ApiError(403, "移動する権限がありません");
    openDrive("/organizations/13/drive");
    fireEvent.click(
      await screen.findByRole("button", { name: "分割素材の操作メニュー" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "移動" }));
    const form = await screen.findByRole("dialog", { name: "移動先を選択" });
    fireEvent.click(await within(form).findByRole("button", { name: "保管" }));
    await waitFor(() => expect(button(form, "ここに移動")).toBeEnabled());
    fireEvent.click(button(form, "ここに移動"));
    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "移動する権限がありません",
    );
  });

  it("改名の失敗を名前の入力で伝え、開き直すと消す", async () => {
    renameError = new ApiError(403, "名前を変更する権限がありません");
    const preview = await openLinked();
    fireEvent.click(button(preview, "名前を変更"));
    const form = await screen.findByRole("dialog", { name: "名前を変更" });
    fireEvent.change(within(form).getByLabelText("名前"), {
      target: { value: "新しい名前" },
    });
    fireEvent.click(button(form, "変更"));
    await expectFailure(preview, form, "名前を変更する権限がありません");
    expect(within(form).getByLabelText("名前")).toHaveValue("新しい名前");

    fireEvent.click(button(form, "閉じる"));
    fireEvent.click(button(preview, "名前を変更"));
    expect(await within(form).findByLabelText("名前")).toHaveValue("分割素材");
    expect(within(form).queryByRole("alert")).not.toBeInTheDocument();
  });

  it("外部公開の失敗を公開の設定で伝える", async () => {
    shareError = new ApiError(403, "外部公開は許可されていません");
    const preview = await openLinked();
    fireEvent.click(button(preview, "外部公開"));
    const form = await screen.findByRole("dialog", { name: "外部公開リンクを作成" });
    fireEvent.click(button(form, "公開リンクを作成"));
    await expectFailure(preview, form, "外部公開は許可されていません");
  });
});
