import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ToastProvider } from "../components/ToastProvider";
import { AuthContext, type AuthContextValue } from "./AuthContext";
import { DiscordCallbackPage } from "./DiscordCallbackPage";
import { InviteSignUpPage } from "./InviteSignUpPage";
import { LoginPage } from "./LoginPage";

const CODE = "secret+code";
const LINK = `/sign-up/invite?${new URLSearchParams({ invite: CODE })}`;
const ROUTE = [{ id: "a".repeat(16), source: "lp_copy", ts: 1798416000 }];
const encodeRef = (value: object) =>
  btoa(JSON.stringify(value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const REF = encodeRef({ v: 1, i: CODE, r: ROUTE, m: "discord" });
const REFERRAL_LINK = `/sign-up/invite#ref=${REF}`;
const DISCORD_ONLY = "Discordアカウントだけで登録できます。";

type Reply = { status?: number; body: unknown };
let replies: Record<string, Reply>;
let sent: { path: string; body: unknown }[];
let router: ReturnType<typeof createBrowserRouter>;
let client: QueryClient;
let user: ReturnType<typeof userEvent.setup>;

const refusal = (code: string, message = "使えません", status = 401): Reply => ({
  status,
  body: { error: { code, message } },
});
const invitation = (extra: object): Reply => ({
  body: {
    invitation: {
      token: CODE,
      kind: "self_service_signup",
      organization: { id: null, name: null },
      role: "organization_admin",
      expires_at: null,
      ...extra,
    },
  },
});
const INVITATION = `/api/v1/organization_invitations/${encodeURIComponent(CODE)}`;
const CHECK = "/api/v1/auth/invitations/check";

beforeEach(() => {
  user = userEvent.setup();
  sent = [];
  replies = {
    "/api/v1/csrf_token": { body: { csrf_token: "csrf" } },
    "/api/v1/auth/discord": { body: { enabled: true } },
    "/api/v1/auth/create": { body: { message: "ok" } },
    [CHECK]: { status: 204, body: null },
    [INVITATION]: invitation({ registration_method: "any" }),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      const path = new URL(input).pathname;
      if (init?.method === "POST")
        sent.push({ path, body: JSON.parse(init.body as string) });
      const { status = 200, body } = replies[path] ?? { status: 404, body: {} };
      return Promise.resolve(
        new Response(status === 204 ? null : JSON.stringify(body), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }),
  );
});

afterEach(() => {
  cleanup();
  router.dispose();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

function open(path: string, status: AuthContextValue["status"] = "unauthenticated") {
  window.history.pushState(null, "", path);
  router = createBrowserRouter([
    { path: "/sign-up", element: <LoginPage key="sign-up" mode="register" /> },
    { path: "/sign-up/invite", element: <InviteSignUpPage /> },
    { path: "/sign-in", element: <LoginPage key="sign-in" mode="login" /> },
    { path: "/auth/discord/callback", element: <DiscordCallbackPage /> },
    { path: "/organization-invitations/:token", element: <p>参加の確認</p> },
    { path: "/organizations/30/drive", element: <p>作成したドライブ</p> },
  ]);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <ToastProvider>
          <AuthContext.Provider value={{ status, user: null } as AuthContextValue}>
            <RouterProvider router={router} />
          </AuthContext.Provider>
        </ToastProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
}

/** 画面を離れた後に、招待コードが残り得る場所をすべて調べる。 */
function expectNoTrace() {
  const caches = [
    ...client
      .getQueryCache()
      .getAll()
      .map(({ queryKey, state }) => [queryKey, state.data]),
    ...client
      .getMutationCache()
      .getAll()
      .map(({ state }) => state.variables),
  ];
  const places = JSON.stringify([
    window.location.href,
    window.history.state,
    router.state.location,
    { ...localStorage },
    { ...sessionStorage },
    document.cookie,
    caches,
  ]);
  expect(places).not.toContain(CODE);
  expect(places).not.toContain(encodeURIComponent(CODE));
  expect(places).not.toContain(REF);
  expect(places).not.toContain(ROUTE[0].id);
}

it("Discord のみのリンクでは、余分な案内なしで Discord のボタンを出す", async () => {
  replies[INVITATION] = invitation({ registration_method: "discord" });
  const { container } = open(LINK);
  expect(await screen.findByRole("button", { name: "Discordで登録" })).toBeVisible();
  expect(screen.queryByText(DISCORD_ONLY)).toBeNull();
  expect(screen.queryByText(/利用するのは、DiscordのユーザーID/)).toBeNull();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(container).not.toHaveTextContent(/組織|管理者|招待コード|ドライブ/);
  expect(container).not.toHaveTextContent(CODE);
});

it.each([
  ["メールアドレスのみのリンク", { registration_method: "email" }],
  ["個別の招待", { kind: "membership" }],
])("%sでは、メールアドレスのフォームだけを出す", async (_label, extra) => {
  replies[INVITATION] = invitation(extra);
  const { container } = open(LINK);
  expect(await screen.findByRole("button", { name: "メールを送信" })).toBeVisible();
  expect(
    screen.queryByText("入力したメールアドレスに確認メールを送信します。"),
  ).toBeNull();
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByRole("button", { name: /Discord/ })).toBeNull();
  expect(container).not.toHaveTextContent(/招待コード|ドライブ/);
  expect(container).not.toHaveTextContent(CODE);
});

it("紹介リンクでは、両方を選べる招待でも Discord だけを出し、経路を送って、離れたら残さない", async () => {
  replies["/api/v1/auth/discord"].body = {
    enabled: true,
    authorization_url: "#authorize",
  };
  const { container } = open(REFERRAL_LINK);
  const button = await screen.findByRole("button", { name: "Discordで登録" });
  expect(screen.queryByRole("radio")).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(container).not.toHaveTextContent(/紹介|経路/);
  expect(window.location.href).toMatch(/\/sign-up\/invite$/);

  await user.click(button);
  await waitFor(() => expect(window.location.hash).toBe("#authorize"));
  expect(sent.at(-1)).toEqual({
    path: "/api/v1/auth/discord",
    body: { invite_code: CODE, referral_route: ROUTE },
  });
  act(() => void window.dispatchEvent(new Event("pagehide")));
  await waitFor(expectNoTrace);
});

it.each([
  ["メールアドレスのみの招待", { registration_method: "email" }],
  ["個別の招待", { kind: "membership" }],
])(
  "%sの紹介リンクでは、認められていない Discord での登録を出さない",
  async (_label, extra) => {
    replies[INVITATION] = invitation(extra);
    open(REFERRAL_LINK);
    expect(
      await screen.findByText("このリンクからは新規登録できません。"),
    ).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("link", { name: "登録済みの方はログイン" })).toBeVisible();
  },
);

it("使えなくなった招待の紹介リンクでは、元の招待と同じ理由を示す", async () => {
  replies[CHECK] = refusal("invitation_exhausted");
  open(REFERRAL_LINK);
  expect(
    await screen.findByText("このリンクは利用可能回数の上限に達しました。"),
  ).toBeVisible();
});

it.each([
  ["読み取れない", "broken"],
  ["未知のバージョンの", encodeRef({ v: 2, i: CODE, r: ROUTE, m: "discord" })],
])("%s紹介リンクでは、通信せずに利用できないと示す", async (_label, ref) => {
  open(`/sign-up/invite?invite=${encodeURIComponent(CODE)}#ref=${ref}`);
  expect(
    await screen.findByRole("heading", { name: "この招待リンクは利用できません" }),
  ).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
});

it("同じ招待を従来のリンクで開き直すと、登録方法を選べる", async () => {
  open(REFERRAL_LINK);
  await screen.findByRole("button", { name: "Discordで登録" });
  await act(() => router.navigate(LINK));
  expect(await screen.findByRole("radio", { name: "メールアドレス" })).toBeChecked();
});

it("両方のリンクではメールアドレスを初めに選び、Discord を選んだら再描画でも戻さない", async () => {
  open(LINK);
  expect(await screen.findByRole("radio", { name: "メールアドレス" })).toBeChecked();
  expect(screen.getByLabelText("表示名")).toBeVisible();
  expect(screen.queryByText(DISCORD_ONLY)).toBeNull();

  await user.click(screen.getByRole("radio", { name: "Discord" }));
  await act(() => client.refetchQueries());
  expect(screen.getByRole("radio", { name: "Discord" })).toBeChecked();
  expect(screen.getByRole("button", { name: "Discordで登録" })).toBeVisible();
  expect(screen.queryByText(DISCORD_ONLY)).toBeNull();
  expect(screen.queryByText(/利用するのは、DiscordのユーザーID/)).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it.each([
  ["discord", "alert"],
  ["any", "button"],
] as const)(
  "Discord を使えないサーバーでは、%s のリンクに Discord を出さない",
  async (registration_method, role) => {
    replies["/api/v1/auth/discord"] = { body: { enabled: false } };
    replies[INVITATION] = invitation({ registration_method });
    open(LINK);
    expect(await screen.findByRole(role)).toHaveTextContent(
      role === "alert" ? "現在、この招待リンクでは登録できません" : "メールを送信",
    );
    expect(screen.queryByRole("button", { name: /Discord/ })).toBeNull();
  },
);

it.each([
  ["無効", INVITATION, refusal("invalid_invitation", "招待が見つかりません", 404)],
  ["期限切れ", CHECK, refusal("invitation_expired", "有効期限が切れています")],
  [
    "使用済み",
    CHECK,
    refusal("invitation_consumed", "この招待コードは既に使用されています"),
  ],
  ["上限到達", CHECK, refusal("invitation_exhausted", "上限に達しました")],
  ["取り消し", CHECK, refusal("invitation_revoked", "無効になっています")],
])(
  "%sの招待では、フォームを出さずに利用できないと示す",
  async (_label, path, reply) => {
    replies[path] = reply;
    const { container } = open(LINK);
    expect(
      await screen.findByRole("heading", { name: "この招待リンクは利用できません" }),
    ).toBeVisible();
    expect(container).not.toHaveTextContent("招待コード");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  },
);

it("確認の通信に失敗したときは、招待が無効とは示さず、やり直せる", async () => {
  replies[INVITATION] = refusal("internal", "混み合っています", 503);
  open(LINK);
  expect(await screen.findByRole("alert")).toHaveTextContent("混み合っています");
  expect(screen.queryByText("この招待リンクは利用できません")).toBeNull();
  replies[INVITATION] = invitation({ registration_method: "email" });
  await user.click(screen.getByRole("button", { name: "再試行" }));
  expect(await screen.findByRole("button", { name: "メールを送信" })).toBeVisible();
});

it("送信した時点で使えなくなっていたら、フォームを閉じて理由を示す", async () => {
  replies["/api/v1/auth/create"] = refusal(
    "invitation_method_not_allowed",
    "選んだ方法で登録できません",
  );
  open(LINK);
  await user.type(
    await screen.findByRole("textbox", { name: "メールアドレス" }),
    "a@example.com",
  );
  await user.click(screen.getByRole("button", { name: "メールを送信" }));
  expect(await screen.findByText("選んだ方法では登録できません。")).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("宛先と違うメールアドレスは、招待を無効と扱わずに直せる", async () => {
  replies["/api/v1/auth/create"] = refusal(
    "invitation_email_mismatch",
    "招待されたメールアドレスを入力してください",
  );
  replies[INVITATION] = invitation({ kind: "membership" });
  open(LINK);
  await user.type(
    await screen.findByRole("textbox", { name: "メールアドレス" }),
    "a@example.com",
  );
  await user.click(screen.getByRole("button", { name: "メールを送信" }));
  expect(
    await screen.findByText("招待されたメールアドレスを入力してください"),
  ).toBeVisible();
  expect(screen.getByRole("textbox", { name: "メールアドレス" })).toHaveValue(
    "a@example.com",
  );
});

it("URL から招待コードを消し、メールの登録へ渡し、離れたらどこにも残さない", async () => {
  open(LINK);
  await user.type(
    await screen.findByRole("textbox", { name: "メールアドレス" }),
    "a@example.com",
  );
  expect(window.location.pathname + window.location.search).toBe("/sign-up/invite");
  expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).toBe("[{},{}]");
  await user.click(screen.getByRole("button", { name: "メールを送信" }));
  expect(await screen.findByRole("button", { name: "メールを再送信" })).toBeVisible();
  expect(sent.at(-1)).toEqual({
    path: "/api/v1/auth/create",
    body: { email: "a@example.com", invite_code: CODE, display_name: "" },
  });

  await user.click(
    screen.getByRole("link", { name: "アカウントをお持ちの方はログイン" }),
  );
  expect(await screen.findByRole("heading", { name: "ログイン" })).toBeVisible();
  await waitFor(expectNoTrace);

  await user.click(screen.getByRole("link", { name: "招待コードで登録する" }));
  expect(await screen.findByLabelText("招待コード")).toHaveValue("");
});

it.each(["membership", "tenant_creation"])(
  "登録済みの人は、%s の招待からログインすると参加の確認画面へ戻る",
  async (kind) => {
    replies[INVITATION] = invitation({ kind });
    open(LINK);
    await user.click(
      await screen.findByRole("link", { name: "アカウントをお持ちの方はログイン" }),
    );
    expect(
      await screen.findByText("ログイン後に招待確認画面へ戻ります。"),
    ).toBeVisible();

    // 認証方式ごとの画面は、どれも同じ処理で戻る。ここでは Discord のログインで確かめる。
    cleanup();
    router.dispose();
    replies["/api/v1/auth/discord/callback"] = { body: { created_organization: null } };
    replies["/api/v1/me"] = {
      body: { data: { id: 1, email: null, role: "member" } },
    };
    open("/auth/discord/callback?code=c&state=s");
    expect(await screen.findByText("参加の確認")).toBeVisible();
    expect(router.state.location.pathname).toBe(
      `/organization-invitations/${encodeURIComponent(CODE)}`,
    );
    expect(localStorage.getItem("mitsubachi.auth.returnPath")).toBeNull();
  },
);

it("使い終えた組織作成の招待でも、登録済みの本人はログインして確認画面へ戻れる", async () => {
  replies[INVITATION] = invitation({ kind: "tenant_creation" });
  replies[CHECK] = refusal("invitation_consumed");
  open(LINK);
  await user.click(await screen.findByRole("link", { name: "登録済みの方はログイン" }));
  expect(await screen.findByText("ログイン後に招待確認画面へ戻ります。")).toBeVisible();
});

it("新規登録専用のリンクからログインへ移っても、戻り先に招待コードを渡さない", async () => {
  open(LINK);
  await user.click(
    await screen.findByRole("link", { name: "アカウントをお持ちの方はログイン" }),
  );
  expect(await screen.findByRole("heading", { name: "ログイン" })).toBeVisible();
  expect(screen.queryByText("ログイン後に招待確認画面へ戻ります。")).toBeNull();
  expect(localStorage).toHaveLength(0);
  await waitFor(expectNoTrace);
});

it("ログイン画面から「戻る」で戻っても、招待コードは復元しない", async () => {
  open(LINK);
  await user.click(
    await screen.findByRole("link", { name: "アカウントをお持ちの方はログイン" }),
  );
  await screen.findByRole("heading", { name: "ログイン" });
  await act(() => router.navigate(-1));
  expect(
    await screen.findByRole("heading", { name: "招待リンクをもう一度開いてください" }),
  ).toBeVisible();
});

it("招待コードの無い URL（再読み込みの後）では、招待リンクを開き直すよう案内する", async () => {
  open("/sign-up/invite");
  expect(
    await screen.findByRole("heading", { name: "招待リンクをもう一度開いてください" }),
  ).toBeVisible();
  expect(
    screen.queryByText("登録を続けるには、元の招待リンクを開き直してください。"),
  ).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

it("Discord へ移るときに招待コードを捨て、戻った後はサーバーの状態だけで登録を終える", async () => {
  // jsdom は外部への移動を実装していないので、URL のハッシュへの移動で代える。
  replies["/api/v1/auth/discord"].body = {
    enabled: true,
    authorization_url: "#authorize",
  };
  replies[INVITATION] = invitation({ registration_method: "discord" });
  open(LINK);
  await user.click(await screen.findByRole("button", { name: "Discordで登録" }));
  await waitFor(() => expect(window.location.hash).toBe("#authorize"));
  expect(sent.at(-1)).toEqual({
    path: "/api/v1/auth/discord",
    body: { invite_code: CODE },
  });

  // bfcache で画面が残される場合も、コードは復元されない。
  act(() => void window.dispatchEvent(new Event("pagehide")));
  expect(screen.getByText("招待リンクをもう一度開いてください")).toBeVisible();
  await waitFor(expectNoTrace);

  cleanup();
  router.dispose();
  replies["/api/v1/auth/discord/callback"] = {
    body: { created_organization: { id: 30, name: "丸山の組織" } },
  };
  replies["/api/v1/me"] = { body: { data: { id: 1, email: null, role: "member" } } };
  open("/auth/discord/callback?code=c&state=s");
  expect(await screen.findByText("作成したドライブ")).toBeVisible();
  expect(sent.at(-1)).toEqual({
    path: "/api/v1/auth/discord/callback",
    body: { code: "c", state: "s" },
  });
});

it("LP などの /sign-up?invite= は専用の画面へ移し、URL にコードを残さない", async () => {
  open(`/sign-up?${new URLSearchParams({ invite: CODE })}`);
  expect(await screen.findByRole("heading", { name: "新規登録" })).toBeVisible();
  expect(screen.queryByLabelText("招待コード")).toBeNull();
  expect(window.location.pathname + window.location.search).toBe("/sign-up/invite");
});

it.each([
  ["self_service_signup", "新規登録専用のリンクです"],
  ["membership", "参加の確認"],
  ["tenant_creation", "参加の確認"],
])("ログイン中の人が %s の招待を開くと、登録フォームを出さない", async (kind, text) => {
  replies[INVITATION] = invitation({ kind });
  open(LINK, "authenticated");
  expect(await screen.findByText(text)).toBeVisible();
  expect(sent).toEqual([]);
});
