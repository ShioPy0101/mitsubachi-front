import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { afterEach, expect, it } from "vitest";

import { useSecretSearchParams } from "./useSecretSearchParams";

function Page() {
  return <p>{useSecretSearchParams().get("code")}</p>;
}

afterEach(() => window.history.replaceState(null, "", "/"));

it("URL から値を消し、画面では使い続けられる", async () => {
  window.history.replaceState(null, "", "/callback?code=secret&state=s");
  const entries = window.history.length;
  const router = createBrowserRouter([{ path: "/callback", element: <Page /> }]);
  render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
  expect(await screen.findByText("secret")).toBeVisible();
  expect(window.location.href).toBe(`${window.location.origin}/callback`);
  // 値の付いた項目を「戻る」の履歴に残さない。
  expect(window.history.length).toBe(entries);
});
