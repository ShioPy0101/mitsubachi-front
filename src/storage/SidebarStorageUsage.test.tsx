import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { apiRequest } from "../api/client";
import { SidebarStorageUsage } from "./SidebarStorageUsage";

vi.mock("../api/client");

const gb = 1_000_000_000;

function renderUsage(limit: number | null, used: number, trash: number) {
  vi.mocked(apiRequest).mockResolvedValue({
    data: {
      storage_limit_bytes: limit,
      storage_used_bytes: used,
      storage_trash_bytes: trash,
    },
  });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <SidebarStorageUsage organizationId={3} />
    </QueryClientProvider>,
  ).container;
}

function widths(container: HTMLElement) {
  return ["files", "trash"].map((kind) =>
    parseFloat(
      container.querySelector<HTMLElement>(`[data-kind="${kind}"]`)!.style.width,
    ),
  );
}

it("shows trash as a part of the total", async () => {
  const container = renderUsage(16 * gb, 8 * gb, 2 * gb);
  const region = await screen.findByRole("region", { name: "ストレージ" });
  expect(region).toHaveTextContent("8 GB / 16 GB 使用中");
  expect(region).toHaveTextContent("うちゴミ箱：2 GB");
  expect(widths(container)).toEqual([37.5, 12.5]);
  expect(apiRequest).toHaveBeenCalledWith(
    "/api/v1/organizations/3/storage_usage",
    expect.anything(),
  );
});

it("omits the breakdown when the trash is empty", async () => {
  renderUsage(15 * gb, 8.4 * gb, 0);
  expect(await screen.findByRole("region")).toHaveTextContent("8.4 GB / 15 GB 使用中");
  expect(screen.queryByText(/ゴミ箱/)).not.toBeInTheDocument();
});

it("keeps the bar inside its frame when usage exceeds a lowered limit", async () => {
  const container = renderUsage(1 * gb, 4 * gb, 1 * gb);
  await screen.findByRole("region");
  expect(widths(container)).toEqual([75, 25]);
});

it("shows a zero limit as a real limit", async () => {
  const zero = renderUsage(0, 0, 0);
  expect(await screen.findByRole("region")).toHaveTextContent("0 GB / 0 GB");
  expect(widths(zero)).toEqual([0, 0]);
});

it("shows nothing at all for an unlimited tenant", async () => {
  const container = renderUsage(null, 8 * gb, 2 * gb);
  await waitFor(() => expect(apiRequest).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(container).toBeEmptyDOMElement();
});
