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
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <AudioNamingSettings organizationId={13} examples={examples} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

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
