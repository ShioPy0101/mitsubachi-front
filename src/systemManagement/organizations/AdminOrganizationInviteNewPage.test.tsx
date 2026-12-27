import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";

import { apiRequest } from "../../api/client";
import { ToastProvider } from "../../components/ToastProvider";
import { AdminOrganizationInviteNewPage } from "./AdminOrganizationInviteNewPage";

vi.mock("../../api/client");

async function issueInvite() {
  vi.mocked(apiRequest).mockImplementation((_path, options) =>
    Promise.resolve({
      data:
        options?.method === "POST"
          ? {
              id: 1,
              organization_id: 7,
              organization_name: "テスト組織",
              code: "fixture+code",
              expires_at: "2099-01-01T00:00:00Z",
            }
          : { id: 7, name: "テスト組織", description: "" },
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <MemoryRouter initialEntries={["/system-admin/organizations/7/invites/new"]}>
          <Routes>
            <Route
              path="/system-admin/organizations/:organizationId/invites/new"
              element={<AdminOrganizationInviteNewPage />}
            />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByLabelText("有効期限"), {
    target: { value: "2099-01-01T09:00" },
  });
  fireEvent.click(screen.getByRole("button", { name: "発行" }));
  await screen.findByText("発行結果");
}

const cases = [
  ["直接登録用URL", `${window.location.origin}/sign-up/invite?invite=fixture%2Bcode`],
  ["LP経由URL", "https://info.mitsubachi.shiosalt.com/#invite=fixture%2Bcode"],
];

it("shows and copies both URLs for a single issued code", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await issueInvite();

  for (const [label, url] of cases) {
    expect(screen.getByLabelText(label)).toHaveValue(url);
    fireEvent.click(screen.getByRole("button", { name: `${label}をコピー` }));
    expect(await screen.findByText(`${label}をコピーしました。`)).toBeVisible();
    expect(writeText).toHaveBeenLastCalledWith(url);
  }
  const posts = vi
    .mocked(apiRequest)
    .mock.calls.filter(([, options]) => options?.method === "POST");
  expect(posts).toHaveLength(1);
});

it("switches only the LP URL between pages without issuing another code", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await issueInvite();
  const requests = vi.mocked(apiRequest).mock.calls.length;
  const select = screen.getByLabelText("LP経由で開くページ");
  expect(select).toHaveValue("/");

  for (const path of ["/station/", "/rail/", "/train/", "/"]) {
    const url = `https://info.mitsubachi.shiosalt.com${path}#invite=fixture%2Bcode`;
    fireEvent.change(select, { target: { value: path } });
    expect(screen.getByLabelText("LP経由URL")).toHaveValue(url);
    expect(screen.getByLabelText("直接登録用URL")).toHaveValue(cases[0][1]);
    fireEvent.click(screen.getByRole("button", { name: "LP経由URLをコピー" }));
    expect(writeText).toHaveBeenLastCalledWith(url);
  }
  expect(vi.mocked(apiRequest).mock.calls).toHaveLength(requests);
});

it.each(cases)("points to the %s field when copying fails", async (label) => {
  const writeText = vi.fn().mockRejectedValue(new Error("denied"));
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  await issueInvite();

  fireEvent.click(screen.getByRole("button", { name: `${label}をコピー` }));
  expect(
    await screen.findByText(`${label}欄から手動でコピーしてください。`),
  ).toBeVisible();
});
