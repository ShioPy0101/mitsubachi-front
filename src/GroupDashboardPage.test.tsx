import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { AuthContext } from "./auth/AuthContext";
import { GroupDashboardPage } from "./GroupDashboardPage";

it("loads the selected membership from the legacy organization-info URL", async () => {
  const key = "mitsubachi.currentOrganizationId";
  const previous = localStorage.getItem(key);
  localStorage.setItem(key, "22");
  const fetch = vi.fn(() =>
    Promise.resolve(
      Response.json({
        data: {
          id: 22,
          name: "選択中の組織",
          member_count: 1,
          current_user_role: "member",
          members: [],
        },
      }),
    ),
  );
  vi.stubGlobal("fetch", fetch);

  try {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthContext.Provider
          value={{
            user: {
              id: 1,
              email: "member@example.test",
              role: "member",
              suspended: false,
              organization: { id: 11, name: "旧所属" },
              memberships: [
                {
                  organization: { id: 11, name: "旧所属" },
                  role: "member",
                  status: "active",
                },
                {
                  organization: { id: 22, name: "選択中の組織" },
                  role: "member",
                  status: "active",
                },
              ],
            },
            status: "authenticated",
            error: null,
            isLoading: false,
            isAuthenticated: true,
            retryAuthCheck: vi.fn(),
          }}
        >
          <MemoryRouter initialEntries={["/settings/group"]}>
            <GroupDashboardPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole("heading", { name: "選択中の組織" })).toBeVisible();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/organizations\/22\/group$/),
      expect.anything(),
    );
  } finally {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  }
});
