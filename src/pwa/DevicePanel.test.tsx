import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render as renderElement, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import { AuthContext, type AuthContextValue } from "../auth/AuthContext";
import { DevicePanel } from "./DevicePanel";
import { watchInstallPrompt } from "./install";
import { pausePushNotifications, syncPushNotifications } from "./pushNotifications";

vi.mock("../api/client");

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";

const render = () =>
  renderElement(
    <QueryClientProvider client={new QueryClient()}>
      <DevicePanel userId={1} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  localStorage.clear();
  vi.mocked(apiRequest).mockReset();
});

describe("DevicePanel", () => {
  it("iOS ではホーム画面への追加と、アプリでのログインを案内する", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE);
    render();
    expect(screen.getByText(/「ホーム画面に追加」/)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("アプリとして開いているときと、追加できないブラウザでは出さない", () => {
    const { container, unmount } = render();
    expect(container).toBeEmptyDOMElement();
    unmount();

    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE);
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(render().container).toBeEmptyDOMElement();
  });

  it("対応するブラウザでは、ボタンを押したときだけインストールの確認を出す", async () => {
    watchInstallPrompt();
    render();
    const prompt = vi.fn(() => Promise.resolve({ outcome: "accepted" }));
    const event = Object.assign(
      new Event("beforeinstallprompt", { cancelable: true }),
      {
        prompt,
      },
    );
    act(() => void window.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(prompt).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "アプリをインストール" }));
    expect(prompt).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("完了の通知", () => {
  const KEY = "BAAB";
  const LABEL = "AI素材整理の完了を通知する";
  let subscription: ReturnType<typeof subscriptionOf> | null;
  let requestPermission: ReturnType<typeof vi.fn<() => Promise<string>>>;

  const subscriptionOf = (key: string, endpoint: string) => ({
    endpoint,
    options: {
      applicationServerKey: Uint8Array.from(atob(key), (c) => c.charCodeAt(0)),
    },
    toJSON: () => ({ keys: { p256dh: "public", auth: "secret" } }),
    unsubscribe: vi.fn(() => {
      subscription = null;
      return Promise.resolve(true);
    }),
  });
  const calls = (method: string) =>
    vi
      .mocked(apiRequest)
      .mock.calls.filter(([, init]) => init?.method === method)
      .map(([, init]) => init?.body);

  beforeEach(() => {
    subscription = null;
    const notification = { permission: "default", requestPermission: () => "" };
    requestPermission = vi.fn(() => {
      notification.permission = "granted";
      return Promise.resolve("granted");
    });
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", Object.assign(notification, { requestPermission }));
    const pushManager = {
      getSubscription: () => Promise.resolve(subscription),
      subscribe: ({ applicationServerKey }: { applicationServerKey: string }) => {
        subscription ??= subscriptionOf(applicationServerKey, "https://push.example/1");
        return Promise.resolve(subscription);
      },
    };
    vi.stubGlobal("navigator", {
      userAgent: "Chrome",
      serviceWorker: { getRegistration: () => Promise.resolve({ pushManager }) },
    });
    vi.mocked(apiRequest).mockImplementation((_path, init) =>
      Promise.resolve(init?.method ? undefined : { data: { public_key: KEY } }),
    );
  });

  it("サーバーが通知を送れなければ出さない", async () => {
    vi.mocked(apiRequest).mockResolvedValue({ data: { public_key: null } });
    const { container } = render();
    await vi.waitFor(() => expect(apiRequest).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("利用者が選んだときだけ許可を求め、端末を登録して、取り消せる", async () => {
    render();
    const toggle = await screen.findByRole("checkbox", { name: LABEL });
    expect(toggle).not.toBeChecked();
    expect(requestPermission).not.toHaveBeenCalled();

    await userEvent.click(toggle);
    await vi.waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).toBeChecked();
    expect(calls("POST")).toEqual([
      { endpoint: "https://push.example/1", p256dh: "public", auth: "secret" },
    ]);

    await userEvent.click(toggle);
    await vi.waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();
    expect(subscription).toBeNull();
    expect(calls("DELETE")).toEqual([{ endpoint: "https://push.example/1" }]);
  });

  it("許可されなければ、有効にせず理由を伝える", async () => {
    requestPermission.mockResolvedValue("denied");
    render();
    const toggle = await screen.findByRole("checkbox", { name: LABEL });
    await userEvent.click(toggle);
    expect(await screen.findByText(/通知が許可されませんでした/)).toBeVisible();
    expect(toggle).not.toBeChecked();
    expect(calls("POST")).toEqual([]);
  });

  it("ログアウトの間は止め、同じ利用者なら戻し、別の利用者には引き継がない", async () => {
    render();
    await userEvent.click(await screen.findByRole("checkbox", { name: LABEL }));
    await vi.waitFor(() => expect(calls("POST")).toHaveLength(1));

    await pausePushNotifications();
    expect(subscription).toBeNull();
    await syncPushNotifications(1);
    expect(subscription).not.toBeNull();
    expect(calls("POST")).toHaveLength(2);

    await syncPushNotifications(2);
    expect(subscription).toBeNull();
    expect(calls("POST")).toHaveLength(2);
  });

  it("サーバーの鍵が替わっていれば、登録を作り直す", async () => {
    render();
    await userEvent.click(await screen.findByRole("checkbox", { name: LABEL }));
    await vi.waitFor(() => expect(calls("POST")).toHaveLength(1));
    const old = subscriptionOf("AAAA", "https://push.example/old");
    subscription = old;
    await syncPushNotifications(1);
    expect(old.unsubscribe).toHaveBeenCalledOnce();
    expect(subscription).not.toBe(old);
  });
});

it("保存を許可している組織があるときだけ、オフラインの設定を出す", async () => {
  vi.stubGlobal("indexedDB", {});
  const auth = {
    status: "authenticated",
    user: { id: 1, memberships: [{ status: "active", organization: { id: 1 } }] },
  } as unknown as AuthContextValue;
  const renderPanel = (allowed: boolean) => {
    vi.mocked(apiRequest).mockResolvedValue({
      data: { enabled: true, audio_organizing: null, offline_transcripts: allowed },
    });
    return renderElement(
      <QueryClientProvider client={new QueryClient()}>
        <AuthContext.Provider value={auth}>
          <DevicePanel userId={1} />
        </AuthContext.Provider>
      </QueryClientProvider>,
    );
  };
  const forbidden = renderPanel(false);
  await vi.waitFor(() => expect(apiRequest).toHaveBeenCalled());
  expect(forbidden.container).toBeEmptyDOMElement();
  forbidden.unmount();

  renderPanel(true);
  const toggle = await screen.findByRole("checkbox", { name: /オフラインで読める/ });
  expect(toggle).not.toBeChecked();
  await userEvent.click(toggle);
  await vi.waitFor(() => expect(toggle).toBeChecked());
});
