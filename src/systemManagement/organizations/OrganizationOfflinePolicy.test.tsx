import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { apiRequest } from "../../api/client";
import { ToastProvider } from "../../components/ToastProvider";
import { OrganizationOfflinePolicy } from "./OrganizationOfflinePolicy";

vi.mock("../../api/client");

it("組織ごとに、文字起こしの端末への保存を許可できる", async () => {
  vi.mocked(apiRequest).mockImplementation((_path, init) =>
    Promise.resolve({
      data: { offline_transcripts_allowed: init?.method === "PATCH" },
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider>
        <OrganizationOfflinePolicy organizationId={3} />
      </ToastProvider>
    </QueryClientProvider>,
  );
  const select = await screen.findByRole("combobox", { name: /端末への保存/ });
  expect(select).toHaveValue("forbidden");
  await userEvent.selectOptions(select, "許可する");
  await userEvent.click(
    screen.getByRole("button", { name: "オフライン保存ポリシーを保存" }),
  );
  expect(
    await screen.findByText("オフライン保存ポリシーを保存しました。"),
  ).toBeVisible();
  expect(apiRequest).toHaveBeenCalledWith(
    "/api/v1/system_admin/organizations/3/offline_policy",
    { method: "PATCH", body: { offline_transcripts_allowed: true } },
  );
  expect(screen.getByRole("combobox")).toHaveValue("allowed");
});
