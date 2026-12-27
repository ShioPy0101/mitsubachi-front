import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

import { apiRequest } from "../../api/client";
import { ToastProvider } from "../../components/ToastProvider";
import { defaultAudioSplitSettings } from "../ai-usage-policies/api";
import { OrganizationReservationDetailPage } from "./OrganizationReservationDetailPage";
import { OrganizationReservationNewPage } from "./OrganizationReservationNewPage";
import { OrganizationReservationsPage } from "./OrganizationReservationsPage";

vi.mock("../../api/client");

const path = "/api/v1/system_admin/organization_reservations";
const pending = {
  id: 5,
  admin_name: "A社 トライアル",
  organization_name: "A社",
  ai_usage_policy: { id: 2, name: "試用" },
  audio_only_uploads: false,
  status: "pending",
  organization: null,
  invite: {
    code: "CODE-1",
    email: null,
    expires_at: "2026-12-30T00:00:00Z",
    used_at: null,
    status: "unused",
  },
  created_at: "2026-12-20T00:00:00Z",
  completed_at: null,
  cancelled_at: null,
};
const policy = (id: number, name: string) => ({
  id,
  name,
  ai_enabled: true,
  transcription_method: "gemini",
  cloud_correction: true,
  proper_noun_correction: false,
  usage_limits_enabled: false,
  limits: {
    cloud_audio_daily_ms: null,
    cloud_audio_monthly_ms: null,
    summary_daily_requests: null,
    summary_monthly_requests: null,
  },
  audio_split_settings: defaultAudioSplitSettings,
  default_policy: id === 1,
  lock_version: 0,
  organization_count: 0,
});
let reservation: Record<string, unknown>;

beforeEach(() => {
  reservation = pending;
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
  vi.mocked(apiRequest)
    .mockReset()
    .mockImplementation(async (url, init) => {
      await Promise.resolve();
      if (url.endsWith("/ai_usage_policies"))
        return {
          data: [policy(1, "標準"), policy(2, "試用")],
          organizations: [],
          maximums: {},
        };
      if (init?.method === "POST" && url.endsWith("/cancel"))
        reservation = {
          ...pending,
          status: "cancelled",
          cancelled_at: "2026-12-21T00:00:00Z",
          invite: { ...pending.invite, status: "revoked" },
        };
      if (init?.method === "POST" && url.endsWith("/invites"))
        reservation = { ...pending, invite: { ...pending.invite, code: "CODE-2" } };
      if (url.startsWith(`${path}?`))
        return {
          data: [reservation],
          meta: { current_page: 1, per_page: 20, total_pages: 1, total_count: 1 },
        };
      return { data: reservation };
    });
});

function renderAt(entry: string) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ToastProvider>
        <MemoryRouter
          initialEntries={[`/system-admin/organization-reservations${entry}`]}
        >
          <Routes>
            <Route path="/system-admin/organization-reservations">
              <Route index element={<OrganizationReservationsPage />} />
              <Route path="new" element={<OrganizationReservationNewPage />} />
              <Route
                path=":reservationId"
                element={<OrganizationReservationDetailPage />}
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

it("shows the default name when none was fixed", async () => {
  reservation = { ...pending, organization_name: null };
  renderAt("/5");
  expect(await screen.findByText("（表示名）の組織")).toBeInTheDocument();
});

it("lists the admin name and the tenant name separately", async () => {
  renderAt("");
  expect(await screen.findByRole("link", { name: "A社 トライアル" })).toHaveAttribute(
    "href",
    "/system-admin/organization-reservations/5",
  );
  const table = within(screen.getByRole("table"));
  expect(table.getByText("A社")).toBeInTheDocument();
  expect(table.getByText("作成待ち")).toBeInTheDocument();
  expect(table.getByText("未使用")).toBeInTheDocument();
});

it("reserves a tenant and shows the same invitation links as an ordinary invite", async () => {
  renderAt("/new");
  fireEvent.change(await screen.findByLabelText(/管理用の名称/), {
    target: { value: " A社 トライアル " },
  });
  fireEvent.change(screen.getByLabelText(/最初の組織名/), {
    target: { value: " " },
  });
  const select = screen.getByLabelText(/AI利用ポリシー/);
  expect(select).toHaveValue("1");
  fireEvent.change(select, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "予約して招待コードを発行" }));

  expect(await screen.findByLabelText("直接登録用URL")).toHaveValue(
    `${window.location.origin}/sign-up/invite?invite=CODE-1`,
  );
  // 空欄の招待先と有効期限は送らず、サーバーの既定に任せる。
  expect(apiRequest).toHaveBeenCalledWith(path, {
    method: "POST",
    body: {
      admin_name: "A社 トライアル",
      ai_usage_policy_id: 2,
      audio_only_uploads: false,
    },
  });
});

it("replaces the invitation code when it is reissued", async () => {
  renderAt("/5");
  fireEvent.click(await screen.findByRole("button", { name: "招待コードを再発行" }));
  expect(await screen.findByText("CODE-2")).toBeInTheDocument();
  expect(screen.queryByText("CODE-1")).not.toBeInTheDocument();
});

it("cancels only after a confirmation and then hides the unusable links", async () => {
  renderAt("/5");
  fireEvent.click(await screen.findByRole("button", { name: "予約を取り消す" }));
  expect(apiRequest).not.toHaveBeenCalledWith(`${path}/5/cancel`, expect.anything());
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "取り消す" }),
  );
  expect(await screen.findByText("失効")).toBeInTheDocument();
  expect(screen.queryByLabelText("直接登録用URL")).not.toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "招待コードを再発行" }),
    ).not.toBeInTheDocument(),
  );
});

it("links a completed reservation to the created tenant", async () => {
  reservation = {
    ...pending,
    status: "completed",
    completed_at: "2026-12-21T00:00:00Z",
    organization: { id: 30, name: "改名後のA社" },
    invite: { ...pending.invite, status: "used", used_at: "2026-12-21T00:00:00Z" },
  };
  renderAt("/5");
  expect(await screen.findByRole("link", { name: "改名後のA社" })).toHaveAttribute(
    "href",
    "/system-admin/organizations/30",
  );
  expect(
    screen.queryByRole("button", { name: "予約を取り消す" }),
  ).not.toBeInTheDocument();
});
