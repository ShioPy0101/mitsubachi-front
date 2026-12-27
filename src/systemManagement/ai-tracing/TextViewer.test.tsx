import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { TextViewer } from "./TextViewer";

it("draws a large response in parts but searches all of it", async () => {
  const text = "あ".repeat(60_000) + "ERROR" + "い".repeat(50_000) + "error";
  render(<TextViewer text={text} label="生レスポンス" />);
  const body = screen.getByLabelText("生レスポンス");
  expect(body.textContent).toHaveLength(50_000);
  expect(screen.getByText("1–50,000文字目 / 全110,010文字")).toBeVisible();

  await userEvent.type(screen.getByRole("searchbox"), "error");
  expect(await screen.findByText("1 / 2件")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "次を表示" }));
  expect(screen.getByText("2 / 2件")).toBeVisible();
  expect(body.querySelector("mark[data-current]")).toHaveTextContent("error");
  expect(body.textContent).toHaveLength(10_010);
});

it("moves to the first match when it is outside the part being shown", async () => {
  render(<TextViewer text={"あ".repeat(60_000) + "ERROR"} label="本文" />);
  await userEvent.type(screen.getByRole("searchbox"), "error{Enter}");
  expect(screen.getByLabelText("本文").querySelector("mark")).toHaveTextContent(
    "ERROR",
  );
});
