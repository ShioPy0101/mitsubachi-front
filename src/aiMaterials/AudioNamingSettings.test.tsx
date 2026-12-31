import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { apiRequest } from "../api/client";
import { ApiError } from "../api/errors";
import { ToastProvider } from "../components/ToastProvider";
import { AudioNamingSettings } from "./AudioNamingSettings";

vi.mock("../api/client");

const inputs = () => screen.getAllByRole<HTMLInputElement>("textbox");
const button = (name: string) => screen.getByRole("button", { name });
const type = (index: number, value: string) =>
  fireEvent.change(inputs()[index], { target: { value } });

function setup(examples: string[]) {
  const client = new QueryClient();
  const settings = (current: string[]) => (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <AudioNamingSettings organizationId={13} examples={current} />
      </ToastProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(settings(examples));
  // 設定を取り直して、内容が変わったとき。
  return (next: string[]) => rerender(settings(next));
}
const values = () => inputs().map(({ value }) => value);

beforeEach(() => {
  vi.mocked(apiRequest)
    .mockReset()
    .mockImplementation((_path, init) =>
      Promise.resolve({
        data: {
          enabled: true,
          audio_organizing: null,
          naming_examples: (init?.body as { naming_examples: string[] })
            .naming_examples,
          can_manage: true,
        },
      } as never),
    );
});

it("設定が無くても1行を出し、入力欄とプレースホルダーで書き方を伝える", () => {
  setup([]);
  expect(screen.getByRole("heading", { name: "素材の命名" })).toBeVisible();
  expect(screen.getByText("どのような名前で素材を保存したいですか？")).toBeVisible();
  expect(inputs()).toHaveLength(1);
  expect(inputs()[0].placeholder).toBe("例：駅名_放送種別");
  expect(inputs()[0].maxLength).toBe(50);
  expect(button("保存")).toBeDisabled();
  fireEvent.click(button("追加"));
  expect(inputs()).toHaveLength(2);
  expect(inputs()[1].placeholder).toBe("例：東京駅_発車放送");
  expect(inputs()[1]).toHaveFocus();
  // 空の行を足しただけでは、保存するものが無い。
  expect(button("保存")).toBeDisabled();
});

it("形式と具体例を1行ずつ足して、空の行を除いて組織に保存する", async () => {
  setup([]);
  type(0, "駅名_放送種別");
  fireEvent.click(button("追加"));
  fireEvent.click(button("追加"));
  type(2, " 東京駅_発車放送 ");
  fireEvent.click(button("保存"));
  await waitFor(() =>
    expect(apiRequest).toHaveBeenCalledWith(
      "/api/v1/organizations/13/audio_preferences",
      {
        method: "PATCH",
        body: { naming_examples: ["駅名_放送種別", "東京駅_発車放送"] },
      },
    ),
  );
  expect(await screen.findByText("素材の命名を保存しました。")).toBeVisible();
  expect(inputs().map(({ value }) => value)).toEqual([
    "駅名_放送種別",
    "東京駅_発車放送",
  ]);
});

it("選んだ行だけを削除し、すべて消すと未設定として保存する", async () => {
  setup(["駅名_放送種別", "東京駅_発車放送"]);
  fireEvent.click(button("希望する名前 1 を削除"));
  expect(inputs().map(({ value }) => value)).toEqual(["東京駅_発車放送"]);
  fireEvent.click(button("希望する名前 1 を削除"));
  expect(inputs().map(({ value }) => value)).toEqual([""]);
  expect(button("希望する名前 1 を削除")).toBeDisabled();
  fireEvent.click(button("保存"));
  await waitFor(() =>
    expect(vi.mocked(apiRequest).mock.lastCall?.[1]?.body).toEqual({
      naming_examples: [],
    }),
  );
});

it("保存に失敗したら、入力を残して理由を出す", async () => {
  vi.mocked(apiRequest).mockRejectedValue(
    new ApiError(422, "素材の名前は1件50文字以内で入力してください。"),
  );
  setup([]);
  type(0, "駅名");
  fireEvent.click(button("保存"));
  expect(await screen.findByRole("alert")).toHaveTextContent("1件50文字以内");
  expect(inputs()[0]).toHaveValue("駅名");
  expect(button("保存")).toBeEnabled();
});

it("20行を超えて追加できない", () => {
  setup(Array.from({ length: 20 }, (_, index) => `形式${index}`));
  expect(button("追加")).toBeDisabled();
});

it("編集していなければ、取り直した設定を反映する", () => {
  const refetched = setup(["駅名"]);
  refetched(["駅名_放送種別", "東京駅_発車放送"]);
  expect(values()).toEqual(["駅名_放送種別", "東京駅_発車放送"]);
  expect(button("保存")).toBeDisabled();
  fireEvent.click(button("追加"));
  type(2, "新宿駅");
  expect(values()).toEqual(["駅名_放送種別", "東京駅_発車放送", "新宿駅"]);
});

it("編集中は、取り直した設定が変わっても入力とフォーカスを残し、そのまま保存できる", async () => {
  const refetched = setup(["駅名"]);
  inputs()[0].focus();
  type(0, "駅名_編集中");
  refetched(["ほかの管理者の形式"]);
  expect(values()).toEqual(["駅名_編集中"]);
  expect(inputs()[0]).toHaveFocus();
  fireEvent.click(button("保存"));
  await waitFor(() =>
    expect(vi.mocked(apiRequest).mock.lastCall?.[1]?.body).toEqual({
      naming_examples: ["駅名_編集中"],
    }),
  );
});

it("保存した後は、取り直した設定をまた反映する", async () => {
  const refetched = setup(["駅名"]);
  type(0, "駅名_放送種別");
  fireEvent.click(button("保存"));
  await screen.findByText("素材の命名を保存しました。");
  expect(button("保存")).toBeDisabled();
  refetched(["駅名_放送種別"]);
  refetched(["ほかの管理者の形式"]);
  expect(values()).toEqual(["ほかの管理者の形式"]);
});
