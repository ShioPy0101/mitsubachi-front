import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { AdminMonitoringPage } from "./AdminMonitoringPage";
import { AdminLayout } from "./AdminScaffold";

describe("system administration navigation", () => {
  it("shows a single console menu with a return to Drive", () => {
    renderLayout("/system-admin/dashboard");

    expect(screen.getByRole("heading", { name: "システム管理" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "組織" })).toHaveAttribute(
      "href",
      "/system-admin/organizations",
    );
    expect(screen.getByRole("link", { name: "共有ドライブへ戻る" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(screen.queryByRole("link", { name: "組織作成" })).not.toBeInTheDocument();
  });

  it("opens operational logs and statistics from one place", () => {
    renderLayout("/system-admin/monitoring");

    expect(screen.getByRole("link", { name: "ファイルアクセス履歴" })).toHaveAttribute(
      "href",
      "/system-admin/file-access-logs",
    );
    expect(screen.getByRole("link", { name: "アップロード統計" })).toHaveAttribute(
      "href",
      "/system-admin/upload-metrics",
    );
  });
});

function renderLayout(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route path="/system-admin/dashboard" element={<h2>概要</h2>} />
          <Route path="/system-admin/monitoring" element={<AdminMonitoringPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}
