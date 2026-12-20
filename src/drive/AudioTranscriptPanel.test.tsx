import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { AudioTranscriptPanel } from "./AudioTranscriptPanel";

const request = vi.hoisted(() => vi.fn());
vi.mock("../api/client", async (original) => ({
  ...(await original<typeof import("../api/client")>()),
  apiRequest: request,
}));

it("46分の全体結果と素材・文章の選択、ダウンロードを保存済み情報から連動する", async () => {
  const material = {
    id: 12,
    start_ms: 1_400_000,
    end_ms: 1_410_000,
    source_ranges: [[1_400_000, 1_410_000]],
    text: "中間の発話。次の文章。",
    summary: "中間の案内",
    title: "中間",
    downloadable: true,
    sentences: [
      {
        id: 101,
        start_ms: 1_400_100,
        end_ms: 1_402_000,
        source_ranges: [[1_400_100, 1_402_000]],
        text: "中間の発話。",
        downloadable: true,
      },
    ],
  };
  request.mockImplementation((path: string) => {
    if (path.endsWith("/exports")) return Promise.resolve({ data: { token: "test" } });
    if (path.includes("/spans?"))
      return Promise.resolve({
        data: {
          materials: [material],
          next_page: null,
          transcription: "冒頭。中間の発話。最後。",
          summary: "録音全体の案内",
        },
      });
    return Promise.resolve({
      data: [
        {
          id: 7,
          created_at: "2026-12-20",
          duration_ms: 2_793_142,
          source_verified: true,
          needs_retranscription: false,
        },
      ],
    });
  });
  const onSelect = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  try {
    render(
      <QueryClientProvider client={client}>
        <AudioTranscriptPanel
          organizationId={9}
          itemId={1793}
          timeMs={0}
          onSelect={onSelect}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("冒頭。中間の発話。最後。")).toBeVisible();
    expect(screen.getByText("録音全体の案内")).toBeVisible();
    fireEvent.click(
      within(screen.getByRole("list", { name: "素材区間" })).getByRole("button", {
        name: /中間/,
      }),
    );
    expect(onSelect).toHaveBeenLastCalledWith(material);
    expect(screen.getByText("中間の案内")).toBeVisible();
    expect(screen.getByText("中間の発話。次の文章。")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /中間の発話。/ }));
    expect(onSelect).toHaveBeenLastCalledWith(material.sentences[0]);
    fireEvent.click(screen.getByRole("button", { name: "選択区間をダウンロード" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        expect.stringMatching(/\/exports$/),
        expect.objectContaining({
          body: { span_ids: [101], selection: "sentences", before_ms: 0, after_ms: 0 },
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "音声全体" }));
    expect(onSelect).toHaveBeenLastCalledWith(undefined);
    expect(screen.getByText("録音全体の案内")).toBeVisible();
  } finally {
    click.mockRestore();
    client.clear();
  }
});

it("素材境界を越える文章を全体表示から選択できる", async () => {
  const sentence = {
    id: 101,
    start_ms: 1100,
    end_ms: 5650,
    source_ranges: [[1100, 5650]],
    text: "次の駅でお降りの方はお知らせください。",
    downloadable: true,
  };
  const materials = [
    {
      id: 1,
      start_ms: 1000,
      end_ms: 4000,
      source_ranges: [[1000, 4000]],
      text: "次の駅でお降りの",
      downloadable: true,
      sentences: [sentence],
    },
    {
      id: 2,
      start_ms: 4250,
      end_ms: 8000,
      source_ranges: [[4250, 8000]],
      text: "方はお知らせください。",
      downloadable: true,
      sentences: [sentence],
    },
  ];
  request.mockImplementation((path: string) =>
    Promise.resolve(
      path.includes("/spans?")
        ? {
            data: {
              materials,
              sentences: [sentence],
              next_page: null,
              transcription: sentence.text,
            },
          }
        : {
            data: [
              {
                id: 7,
                created_at: "2026-12-21",
                duration_ms: 10000,
                source_verified: true,
                needs_retranscription: false,
              },
            ],
          },
    ),
  );
  const client = new QueryClient();
  const onSelect = vi.fn();
  try {
    render(
      <QueryClientProvider client={client}>
        <AudioTranscriptPanel
          organizationId={9}
          itemId={1793}
          timeMs={4300}
          onSelect={onSelect}
        />
      </QueryClientProvider>,
    );
    const button = await screen.findByRole("button", {
      name: /次の駅でお降りの方はお知らせください。/,
    });
    fireEvent.click(button);
    expect(onSelect).toHaveBeenLastCalledWith(sentence);
    expect(button.closest("li")).toHaveAttribute("data-playing", "true");
    expect(
      screen.getByRole("button", { name: "選択区間をダウンロード" }),
    ).toBeEnabled();
  } finally {
    client.clear();
  }
});
