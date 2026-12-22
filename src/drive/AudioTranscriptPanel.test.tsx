import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { useState } from "react";
import { it, expect, vi } from "vitest";
import { AudioTranscriptPanel } from "./AudioTranscriptPanel";
import { useMaterialSelection } from "./materialSelection";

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
    // 素材区間の本文は文章区間の一覧で示し、同じ本文を別の場所に出さない。
    expect(screen.queryByText("中間の発話。次の文章。")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /中間の発話。/ }));
    expect(onSelect).toHaveBeenLastCalledWith(material.sentences[0]);
    // 選んだ文章区間の時刻と本文は一覧の 1 か所だけ。
    expect(screen.getAllByText(/23:20\.1/)).toHaveLength(1);
    expect(screen.getAllByText("中間の発話。")).toHaveLength(1);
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

function runs(duration = 600_000) {
  return {
    data: [
      {
        id: 7,
        created_at: "2026-12-23",
        duration_ms: duration,
        source_verified: true,
        needs_retranscription: false,
      },
    ],
  };
}

function SelectionPanel({ gainDb = 0 }: { gainDb?: number }) {
  const [run, setRun] = useState<{ id: number; source_verified: boolean }>();
  const selection = useMaterialSelection(
    "/api/v1/organizations/9/drive_items/1793/audio_transcripts",
    undefined,
    run,
  );
  return (
    <AudioTranscriptPanel
      organizationId={9}
      itemId={1793}
      timeMs={0}
      onSelect={() => {}}
      selection={selection}
      gainDb={gainDb}
      onRunChange={setRun}
    />
  );
}

it("すべての素材区間を既定で選び、外した区間を除いて余白と音量の倍率とともに一度にダウンロードする", async () => {
  // 150 件の素材区間。一覧のページには一部（ここでは 10 件）しか無い。
  const ranges = Array.from({ length: 150 }, (_, index) => ({
    id: index + 1,
    start_ms: index * 3000,
    end_ms: index * 3000 + 1000,
    downloadable: index !== 149,
  }));
  const page = ranges.slice(0, 10).map((range) => ({
    ...range,
    source_ranges: [[range.start_ms, range.end_ms]],
    text: `案内${range.id}`,
    title: `案内${range.id}`,
    sentences: [],
  }));
  request.mockReset().mockImplementation((path: string) => {
    if (path.endsWith("/exports")) return Promise.resolve({ data: { token: "t" } });
    if (path.includes("view=material_ranges"))
      return Promise.resolve({ data: { materials: ranges } });
    if (path.includes("/spans?"))
      return Promise.resolve({ data: { materials: page, next_page: 2 } });
    return Promise.resolve(runs());
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  try {
    render(
      <QueryClientProvider client={client}>
        <SelectionPanel gainDb={12.4} />
      </QueryClientProvider>,
    );
    const download = await screen.findByRole("button", {
      name: "素材区間をダウンロード",
    });
    // 一覧をスクロールしたりチェックボックスを触ったりせずに、ダウンロードできる全区間が選ばれている。
    expect(screen.getByText(/149\/150区間/)).toBeVisible();
    const box = screen.getByRole("checkbox", {
      name: "0:03.0からの素材区間をダウンロードする",
    });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(screen.getByText(/148\/150区間/)).toBeVisible();
    fireEvent.click(download);
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        expect.stringMatching(/\/exports$/),
        expect.objectContaining({
          body: {
            span_ids: ranges
              .filter(({ id }) => id !== 2 && id !== 150)
              .map(({ id }) => id),
            selection: "materials",
            before_ms: 1000,
            after_ms: 1000,
            gain_db: 12.4,
          },
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "全解除" }));
    expect(box).not.toBeChecked();
    expect(download).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "全選択" }));
    expect(box).toBeChecked();
    expect(screen.getByText(/149\/150区間/)).toBeVisible();
  } finally {
    click.mockRestore();
    client.clear();
  }
});

it("文章区間の本文をその場で直し、履歴の差分からAIの出力に戻す", async () => {
  const sentence = {
    id: 101,
    start_ms: 1000,
    end_ms: 3000,
    source_ranges: [[1000, 3000]],
    text: "次は新得です。",
    revision: 0,
    downloadable: true,
  };
  let current = { ...sentence };
  const history = {
    sentence_id: 101,
    head: 1,
    original: { text: "次は新得です。", start_ms: 1000, end_ms: 3000 },
    revisions: [
      {
        number: 1,
        parent: 0,
        text: "次は新得に停まります。",
        restored_from: null,
        user: { id: 3, name: "山田" },
        created_at: "2026-12-23T05:00:00Z",
      },
    ],
  };
  request
    .mockReset()
    .mockImplementation(
      (path: string, options?: { method?: string; body?: unknown }) => {
        if (path.endsWith("/revisions") && options?.method === "POST") {
          const body = options.body as {
            text?: string;
            restore_revision?: number;
            base_revision: number;
          };
          if (body.text) current = { ...current, text: body.text, revision: 1 };
          else current = { ...current, text: "次は新得です。", revision: 2 };
          return Promise.resolve({ data: history });
        }
        if (path.endsWith("/revisions")) return Promise.resolve({ data: history });
        if (path.includes("view=material_ranges"))
          return Promise.resolve({ data: { materials: [] } });
        if (path.includes("/spans?"))
          return Promise.resolve({
            data: { materials: [], sentences: [current], next_page: null },
          });
        return Promise.resolve(runs(10_000));
      },
    );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    render(
      <QueryClientProvider client={client}>
        <SelectionPanel />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /次は新得です。/ }));
    const editMode = screen.getByRole("button", { name: "本文を修正" });
    fireEvent.click(editMode);
    // 選んだ文章区間の枠の中で、本文の修正と修正履歴を切り替える。
    expect(editMode).toHaveAttribute("aria-pressed", "true");
    expect(editMode.closest("li")).toHaveAttribute("data-selected", "true");
    expect(screen.getByRole("button", { name: "修正履歴" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    const editor = screen.getByRole("textbox", { name: "文章区間の本文" });
    fireEvent.change(editor, { target: { value: "次は新得に停まります。" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        "/api/v1/organizations/9/drive_items/1793/audio_transcripts/7/sentences/101/revisions",
        expect.objectContaining({
          method: "POST",
          body: { text: "次は新得に停まります。", base_revision: 0 },
        }),
      ),
    );
    expect(
      await screen.findByRole("button", { name: /次は新得に停まります。/ }),
    ).toBeVisible();
    expect(screen.getByText(/修正済み/)).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "修正履歴" }));
    const list = await screen.findByRole("list", { name: "修正履歴" });
    // 差分：消えた文字と加わった文字。消えた文字を除くと新しい本文、加わった文字を除くと元の本文。
    const diff = within(list).getAllByRole("listitem")[0].querySelector("p")!;
    expect(diff.querySelector("del")).not.toBeNull();
    expect(diff.querySelector("ins")).not.toBeNull();
    const without = (tag: string) =>
      Array.from(diff.childNodes)
        .filter((node) => node.nodeName !== tag)
        .map((node) => node.textContent)
        .join("");
    expect(without("DEL")).toBe("次は新得に停まります。");
    expect(without("INS")).toBe("次は新得です。");
    expect(within(list).getByText(/山田/)).toBeVisible();
    // 現在の版には戻すボタンを出さず、AI の初期出力は人の修正と分けて示す。
    const [latest, original] = within(list).getAllByRole("listitem");
    expect(within(latest).getByText("現在の版")).toBeVisible();
    expect(within(latest).queryByRole("button", { name: "この版に戻す" })).toBeNull();
    expect(original).toHaveAttribute("data-origin", "ai");
    expect(within(original).getByText("AIの初期出力")).toBeVisible();
    fireEvent.click(within(list).getByRole("button", { name: "この版に戻す" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        expect.stringMatching(/\/revisions$/),
        expect.objectContaining({ body: { restore_revision: 0, base_revision: 1 } }),
      ),
    );
  } finally {
    client.clear();
  }
});
