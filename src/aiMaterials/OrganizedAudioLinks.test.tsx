import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";

import { ToastProvider } from "../components/ToastProvider";
import type { AudioJob } from "./audioJobs";
import { OrganizedAudioLinks } from "./OrganizedAudioLinks";

it.each([
  [{ folder_mode: "existing" }, 0],
  [{ folder_mode: "existing", naming_only: true }, 1],
  [{ folder_mode: "none" }, 1],
])("%jの処理の、保存先フォルダへの入口は%d件", (processing_options, count) => {
  const job = { id: 1, source_id: 41, output_folder_id: null, processing_options };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ToastProvider>
          <OrganizedAudioLinks organizationId={13} job={job as unknown as AudioJob} />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getByRole("link", { name: "元音声を開く" })).toBeInTheDocument();
  expect(
    screen.queryAllByRole("button", { name: "保存先フォルダを開く" }),
  ).toHaveLength(count);
});
