import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { API_BASE_URL } from "../api/client";
import { AuthProvider } from "./AuthProvider";
import { RequireAuth } from "./RequireAuth";
import { VerifyPage } from "./VerifyPage";

describe("VerifyPage", () => {
  it("opens the organization created by the registration", async () => {
    // 以前に選んでいた組織と、残っていた戻り先より優先する。
    localStorage.setItem("mitsubachi.currentOrganizationId", "7");
    localStorage.setItem("mitsubachi.auth.returnPath", "/organization-invitations/old");
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : input.toString();
        if (url.endsWith("/auth/verify"))
          return Promise.resolve(
            jsonResponse({
              message: "ok",
              created_organization: { id: 30, name: "丸山の組織" },
            }),
          );
        if (url.endsWith("/csrf_token"))
          return Promise.resolve(jsonResponse({ csrf_token: "csrf" }));
        return Promise.resolve(jsonResponse({ data: currentUser() }));
      }),
    );
    renderVerificationRoute();
    expect(await screen.findByText("Created drive")).toBeInTheDocument();
    expect(localStorage.getItem("mitsubachi.auth.returnPath")).toBeNull();
    localStorage.clear();
  });

  it.each([
    ["registration", "招待コードで登録をやり直す", "/sign-up"],
    ["login", "ログインリンクを再発行する", "/sign-in"],
  ])("offers a way to retry a failed %s link", async (purpose, name, href) => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : input.toString();
        return Promise.resolve(
          url.endsWith("/csrf_token")
            ? jsonResponse({ csrf_token: "csrf" })
            : jsonResponse({ error: { code: "authentication_failed" } }, 401),
        );
      }),
    );
    renderVerificationRoute(`&purpose=${purpose}`);
    expect(await screen.findByRole("link", { name })).toHaveAttribute("href", href);
  });

  it("explains why a self-service registration is closed", async () => {
    const message = "この招待リンクは利用可能回数の上限に達しました";
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : input.toString();
        return Promise.resolve(
          url.endsWith("/csrf_token")
            ? jsonResponse({ csrf_token: "csrf" })
            : jsonResponse({ error: { code: "invitation_exhausted", message } }, 401),
        );
      }),
    );
    renderVerificationRoute("&purpose=registration");
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(
      screen.getByRole("link", { name: "登録済みの方はログイン" }),
    ).toHaveAttribute("href", "/sign-in");
  });

  it("cancels the initial session check before verifying a magic link", async () => {
    const events: string[] = [];
    let meRequestCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        if (url === `${API_BASE_URL}/api/v1/me`) {
          meRequestCount += 1;
          if (meRequestCount === 1) {
            events.push("me:start");
            return new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener("abort", () => {
                events.push("me:abort");
                reject(new DOMException("Aborted", "AbortError"));
              });
            });
          }

          events.push("me:authenticated");
          return Promise.resolve(jsonResponse({ data: currentUser() }));
        }
        if (url === `${API_BASE_URL}/api/v1/csrf_token`) {
          events.push("csrf");
          return Promise.resolve(jsonResponse({ csrf_token: "csrf" }));
        }
        if (url === `${API_BASE_URL}/api/v1/auth/verify`) {
          events.push("verify");
          return Promise.resolve(jsonResponse({ message: "ok" }));
        }

        throw new Error(`Unexpected request: ${url}`);
      }),
    );

    renderVerificationRoute();

    expect(await screen.findByText("Protected content")).toBeInTheDocument();
    await waitFor(() => {
      expect(events.indexOf("me:abort")).toBeLessThan(events.indexOf("verify"));
    });
    expect(events).toContain("me:authenticated");
  });
});

function renderVerificationRoute(query = "") {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[`/auth/verify?token=magic-link-token${query}`]}>
          <Routes>
            <Route path="/auth/verify" element={<VerifyPage />} />
            <Route element={<RequireAuth />}>
              <Route path="/" element={<div>Protected content</div>} />
              <Route
                path="/organizations/30/drive"
                element={<div>Created drive</div>}
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function currentUser() {
  return {
    id: 1,
    organization_id: 7,
    organization_name: "Mitsubachi",
    email: "user@example.com",
    name: "User",
    role: "member",
  };
}
