import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AudioMaterialPanel } from "./AudioMaterialPanel";
import { DRIVE_ITEM_MIME, queueAudioJobs } from "./audioJobs";
import { fetchDriveItems, uploadAiAudio } from "../drive/api";

vi.mock("../drive/api", () => ({ fetchDriveItems: vi.fn(), uploadAiAudio: vi.fn() }));
vi.mock("./audioJobs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./audioJobs")>()),
  queueAudioJobs: vi.fn(),
  fetchAudioJobs: vi.fn().mockResolvedValue([]),
}));

const wav = {
  id: 7,
  name: "案内A",
  item_type: "file" as const,
  extension: "wav",
  content_type: "audio/wav",
};
const mp3 = {
  id: 8,
  name: "案内B",
  item_type: "file" as const,
  extension: "mp3",
  content_type: "audio/mpeg",
};
const text = {
  id: 9,
  name: "テキスト",
  item_type: "file" as const,
  extension: "txt",
  content_type: "text/plain",
};

describe("AudioMaterialPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchDriveItems).mockResolvedValue([wav, mp3, text]);
    vi.mocked(queueAudioJobs).mockResolvedValue([]);
  });

  it("adds multiple Drive sounds by ID, rejects other files and supports removal before submission", async () => {
    const panel = renderPanel();
    fireEvent.drop(panel, {
      dataTransfer: {
        types: [DRIVE_ITEM_MIME, "Files"],
        getData: () => JSON.stringify({ organizationId: 3, itemIds: [7, 8, 9, 7] }),
        files: [new File(["audio"], "never-upload.mp3")],
      },
    });
    expect(screen.getByText("案内A")).toBeInTheDocument();
    expect(screen.getByText("案内B")).toBeInTheDocument();
    expect(screen.queryByText("テキスト")).not.toBeInTheDocument();
    expect(screen.getByText(/追加できません/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "案内Aを取り除く" }));
    fireEvent.click(screen.getByRole("button", { name: "音声分割を予約" }));
    await waitFor(() =>
      expect(queueAudioJobs).toHaveBeenCalledWith(3, [8], null, expect.any(String)),
    );
    expect(uploadAiAudio).not.toHaveBeenCalled();
  });

  it("adds existing material using the picker without drag and drop", async () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "既存の素材から選択" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "案内A" }));
    fireEvent.click(screen.getByRole("button", { name: "選んだ音声を追加" }));
    expect(screen.getByRole("button", { name: "案内Aを取り除く" })).toBeInTheDocument();
  });
});

function renderPanel() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <AudioMaterialPanel
          organizationId={3}
          canUpload
          canSplit
          visibleItems={[wav, mp3, text]}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.getByRole("region", { name: "音声素材アップロード" });
}
