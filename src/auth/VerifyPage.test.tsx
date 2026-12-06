import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { API_BASE_URL } from "../api/client";
import { AuthProvider } from "./AuthProvider";
import { RequireAuth } from "./RequireAuth";
import { AUTH_RETURN_PATH_KEY } from "./returnPath";
import { VerifyPage } from "./VerifyPage";

describe("VerifyPage", () => {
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

  it("returns to the AI material after verifying the login link", async () => {
    localStorage.setItem(AUTH_RETURN_PATH_KEY, "/organizations/7/ai-materials/42");
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string) => {
        if (input.endsWith("/me"))
          return Promise.resolve(jsonResponse({ data: currentUser() }));
        if (input.endsWith("/csrf_token"))
          return Promise.resolve(jsonResponse({ csrf_token: "csrf" }));
        if (input.endsWith("/auth/verify"))
          return Promise.resolve(jsonResponse({ message: "ok" }));
        throw new Error(`Unexpected request: ${input}`);
      }),
    );

    renderVerificationRoute();

    expect(await screen.findByText("AI material 42")).toBeInTheDocument();
    expect(localStorage.getItem(AUTH_RETURN_PATH_KEY)).toBeNull();
  });
});

function renderVerificationRoute() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={["/auth/verify?token=magic-link-token"]}>
          <Routes>
            <Route path="/auth/verify" element={<VerifyPage />} />
            <Route element={<RequireAuth />}>
              <Route path="/drive" element={<div>Protected content</div>} />
              <Route
                path="/organizations/7/ai-materials/42"
                element={<div>AI material 42</div>}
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
