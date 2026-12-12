import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { apiRequest } from "../../api/client";
import { GatewaySettingsPage } from "./GatewaySettingsPage";

vi.mock("../../api/client");

it("lets the system administrator save a DevKit limit from the gateway settings page", async () => {
  let limit = 20;
  vi.mocked(apiRequest).mockImplementation((path, options) => {
    if (path === "/api/v1/system_admin/ai_gateway_settings") {
      if (options?.method === "PATCH") {
        expect(options.body).toEqual({ request_limit: 35 });
        limit = 35;
      }
      return Promise.resolve({
        data: {
          request_limit: limit,
          development_gateway: true,
          monthly_limit_micro_usd: null,
          daily_audio_ms_limit: null,
          daily_gemini_call_limit: null,
          requests_per_minute: null,
          maximum_concurrency: null,
        },
      });
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <GatewaySettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const input = await screen.findByRole("spinbutton", {
    name: "起動後のリクエスト回数上限",
  });
  expect(input).toHaveValue(20);
  fireEvent.change(input, { target: { value: "35" } });
  fireEvent.click(screen.getByRole("button", { name: "上限を保存" }));
  expect(await screen.findByText("上限を保存しました。")).toBeVisible();
  expect(
    screen.getByRole("spinbutton", { name: "起動後のリクエスト回数上限" }),
  ).toHaveValue(35);
});
