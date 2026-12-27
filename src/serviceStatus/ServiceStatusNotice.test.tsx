import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { API_BASE_URL, apiRequest } from "../api/client";
import { createAppQueryClient } from "../api/queryClient";
import { ToastProvider, useToast } from "../components/ToastProvider";
import { ServiceStatusNotice } from "./ServiceStatusNotice";

const LIVE = `${API_BASE_URL}/api/health/live`;
const update = () => suspended("service_update", "アップデート中です。");
const maintenance = () => suspended("service_maintenance", "メンテナンス中です。");

let replies: Record<string, () => Response>;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  replies = { "/": () => html("/assets/index-old.js") };
  fetchMock = vi.fn((input: RequestInfo | URL) => {
    const reply = replies[input as string];
    return reply ? Promise.resolve(reply()) : Promise.reject(new TypeError("offline"));
  });
  vi.stubGlobal("fetch", fetchMock);
  const script = document.createElement("script");
  script.type = "module";
  script.setAttribute("src", "/assets/index-old.js");
  // jsdom に読み込ませず、属性だけを使う。
  script.dataset.test = "entry";
  document.head.append(script);
});

afterEach(() => {
  vi.useRealTimers();
  document.querySelector("script[data-test]")?.remove();
});

describe("ServiceStatusNotice", () => {
  it.each([
    ["アップデート中です。しばらくお待ちください。", update],
    ["メンテナンス中です。しばらくお待ちください。", maintenance],
  ])("API の応答から停止の種類を判別して「%s」と案内する", async (message, reply) => {
    replies[`${API_BASE_URL}/items`] = reply;
    renderApp();
    expect(await screen.findByText(message)).toBeVisible();
    // 停止中は、同じ要求を繰り返さない。
    expect(calls(`${API_BASE_URL}/items`)).toBe(1);
  });

  it("停止による操作の失敗は、停止の案内と重ねて通知しない", async () => {
    const message = "アップデート中です。しばらくお待ちください。";
    replies[`${API_BASE_URL}/items`] = () => suspended("service_update", message);
    renderApp();
    await screen.findByText(message);
    await userEvent
      .setup({ advanceTimers: vi.advanceTimersByTime })
      .click(screen.getByRole("button", { name: "失敗を通知" }));
    expect(screen.getAllByText(message)).toHaveLength(1);
  });

  it("停止と関係のない 503 では案内しない", async () => {
    replies[`${API_BASE_URL}/other`] = () =>
      Response.json(
        { error: { code: "storage_unavailable", message: "保存先" } },
        { status: 503 },
      );
    replies[`${API_BASE_URL}/items`] = () => Response.json(["a"]);
    renderApp();
    await expect(apiRequest("/other")).rejects.toThrow("保存先");
    expect(screen.queryByText(/しばらくお待ちください/)).not.toBeInTheDocument();
  });

  it("復帰したら失敗した一覧だけを取り直し、入力中の内容を残す", async () => {
    replies[`${API_BASE_URL}/items`] = () => Response.json(["a"]);
    replies[`${API_BASE_URL}/broken`] = update;
    renderApp("/items", "/broken");
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.type(await screen.findByLabelText("名前"), "入力の途中");
    await screen.findByText(/アップデート中です/);

    replies[LIVE] = update;
    await advance();
    expect(screen.getByText(/アップデート中です/)).toBeVisible();

    replies[LIVE] = () => Response.json({ status: "ok" });
    replies[`${API_BASE_URL}/broken`] = () => Response.json(["b"]);
    await advance();
    expect(await screen.findByText("/broken: b")).toBeVisible();
    expect(screen.queryByText(/アップデート/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("名前")).toHaveValue("入力の途中");
    expect(calls(`${API_BASE_URL}/items`)).toBe(1);
  });

  it("新しい版が公開されたら再読み込みを利用者に任せる", async () => {
    replies[`${API_BASE_URL}/items`] = update;
    renderApp();
    await screen.findByText(/アップデート中です/);

    replies[LIVE] = () => Response.json({ status: "ok" });
    replies["/"] = () => html("/assets/index-new.js");
    replies[`${API_BASE_URL}/items`] = () => Response.json(["a"]);
    await advance();
    expect(await screen.findByText("アップデートが完了しました。")).toBeVisible();
    expect(screen.getByRole("button", { name: "再読み込み" })).toBeVisible();

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getByRole("button", { name: "通知を閉じる" }));
    expect(screen.queryByText(/アップデート/)).not.toBeInTheDocument();
  });

  it("停止の応答がなくなったら、アップデート中とは案内しない", async () => {
    replies[`${API_BASE_URL}/items`] = update;
    renderApp();
    await screen.findByText(/アップデート中です/);

    replies[LIVE] = () => new Response("Bad Gateway", { status: 502 });
    await advance();
    expect(
      await screen.findByText("サーバーに接続できません。しばらくお待ちください。"),
    ).toBeVisible();
    expect(screen.queryByText(/アップデート中/)).not.toBeInTheDocument();
  });
});

function renderApp(...paths: string[]) {
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <ToastProvider pinned={<ServiceStatusNotice />}>
        <label>
          名前
          <input />
        </label>
        <FailingAction />
        {(paths.length ? paths : ["/items"]).map((path) => (
          <Items key={path} path={path} />
        ))}
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function FailingAction() {
  const toast = useToast();
  const run = () =>
    apiRequest("/items").catch((error: Error) =>
      toast.show({ tone: "danger", message: error.message }),
    );
  return <button onClick={() => void run()}>失敗を通知</button>;
}

function Items({ path }: { path: string }) {
  const { data } = useQuery({
    queryKey: [path],
    queryFn: () => apiRequest<string[]>(path),
  });
  return <p>{data ? `${path}: ${data.join()}` : "読み込み中"}</p>;
}

async function advance() {
  await act(() => vi.advanceTimersByTimeAsync(10_000));
}

function calls(url: string) {
  return fetchMock.mock.calls.filter(([input]) => input === url).length;
}

function suspended(code: string, message: string) {
  return Response.json({ error: { code, message } }, { status: 503 });
}

function html(entry: string) {
  return new Response(`<script type="module" src="${entry}"></script>`);
}
