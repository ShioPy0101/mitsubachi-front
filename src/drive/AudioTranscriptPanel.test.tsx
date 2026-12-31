import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, it, expect, vi } from "vitest";
import type { AudioWaveform } from "../aiMaterials/waveformPeaks";
import { AuthContext } from "../auth/AuthContext";
import { AudioTranscriptPanel } from "./AudioTranscriptPanel";
import { useMaterialSelection } from "./materialSelection";
import { SentenceRow } from "./SentenceRevisions";

const request = vi.hoisted(() => vi.fn());
const downloadDriveItem = vi.hoisted(() => vi.fn());
vi.mock("./api", async (original) => ({
  ...(await original<typeof import("./api")>()),
  downloadDriveItem,
}));
vi.mock("../api/client", async (original) => ({
  ...(await original<typeof import("../api/client")>()),
  apiRequest: request,
}));

beforeEach(() => {
  downloadDriveItem.mockReset().mockResolvedValue(undefined);
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal(
    this: HTMLDialogElement,
  ) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  });
});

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
      within(screen.getByRole("list", { name: "素材" })).getByRole("button", {
        name: /中間/,
      }),
    );
    expect(onSelect).toHaveBeenLastCalledWith(material);
    expect(screen.getByText("中間の案内")).toBeVisible();
    // 素材の本文は文字起こしの一覧で示し、同じ本文を別の場所に出さない。
    expect(screen.queryByText("中間の発話。次の文章。")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /中間の発話。/ }));
    expect(onSelect).toHaveBeenLastCalledWith(material.sentences[0]);
    // 選んだ文章の時刻と本文は一覧の 1 か所だけ。
    expect(screen.getAllByText(/23:20\.1/)).toHaveLength(1);
    expect(screen.getAllByText("中間の発話。")).toHaveLength(1);
    // 文章だけのダウンロードも、選んでいる文章の操作から共通の設定を開いて行う。余白は付けないのが既定。
    fireEvent.click(screen.getByRole("button", { name: "この文章をダウンロード" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "ダウンロード" })).getByRole("button", {
        name: "ダウンロード",
      }),
    );
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        expect.stringMatching(/\/exports$/),
        expect.objectContaining({
          body: { span_ids: [101], selection: "sentences", before_ms: 0, after_ms: 0 },
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "素材一覧" }));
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
    // ダウンロードの入口は、プレビューの上部だけに置く。
    expect(screen.queryByRole("button", { name: "ダウンロード" })).toBeNull();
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

// 最大振幅 0.1（-20 dB）。-1 dBFS にする倍率は 19 dB。
const quiet = { durationMs: 10, bucketMs: 10, peaks: Float32Array.of(0.1) };
const quietStereo: AudioWaveform = {
  ...quiet,
  channels: [Float32Array.of(0.2), Float32Array.of(0.01)],
};

// 「設定を開く」は、プレビューの上部にあるダウンロードのボタンの代わり。
function SelectionPanel({
  autoVolume = false,
  waveform,
}: {
  autoVolume?: boolean;
  waveform?: AudioWaveform;
}) {
  const [open, setOpen] = useState(false);
  const [run, setRun] = useState<{ id: number; source_verified: boolean }>();
  const selection = useMaterialSelection(
    "/api/v1/organizations/9/drive_items/1793/audio_transcripts",
    undefined,
    run,
  );
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        設定を開く
      </button>
      <AudioTranscriptPanel
        organizationId={9}
        itemId={1793}
        timeMs={0}
        onSelect={() => {}}
        selection={selection}
        autoVolume={autoVolume}
        waveform={waveform}
        downloadOpen={open}
        onDownloadClose={() => setOpen(false)}
        onRunChange={setRun}
      />
    </>
  );
}

it("すべての素材を既定で選び、外した素材を除いて余白と音量の倍率とともに一度にダウンロードする", async () => {
  // 150 件の素材。一覧のページには一部（ここでは 10 件）しか無い。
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
        <SelectionPanel autoVolume waveform={quiet} />
      </QueryClientProvider>,
    );
    const download = screen.getByRole("button", { name: "設定を開く" });
    // 一覧をスクロールしたりチェックボックスを触ったりせずに、ダウンロードできる全素材が選ばれている。
    // 選んだ数と合計時間（前後 1 秒の余白を含む）は見出しに出す。
    expect(await screen.findByText(/149\/150件・合計 7:26\.0/)).toBeVisible();
    const box = screen.getByRole("checkbox", {
      name: "0:03.0からの素材をダウンロードする",
    });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(screen.getByText(/148\/150件/)).toBeVisible();
    // 余白などの設定は常に出さず、ダウンロードを押したときのダイアログで変える。
    expect(screen.queryByLabelText("前の余白（秒）")).toBeNull();
    fireEvent.click(download);
    const dialog = screen.getByRole("dialog", { name: "ダウンロード" });
    expect(within(dialog).getByRole("radio", { name: /選択した素材/ })).toBeChecked();
    expect(
      within(dialog).getByRole("switch", { name: "音量を自動調整する" }),
    ).toBeChecked();
    fireEvent.change(within(dialog).getByLabelText("後の余白（秒）"), {
      target: { value: "1.5" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "ダウンロード" }));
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
            after_ms: 1500,
            gain_db: 19,
          },
        }),
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "全解除" }));
    expect(box).not.toBeChecked();
    // チェックが無くても、元の音声とすべての素材はダウンロードできる。
    expect(download).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "全選択" }));
    expect(box).toBeChecked();
    expect(screen.getByText(/149\/150件/)).toBeVisible();
  } finally {
    click.mockRestore();
    client.clear();
  }
});

describe("ダウンロードする範囲", () => {
  const ranges = [
    { id: 1, start_ms: 10_000, end_ms: 20_000, downloadable: true },
    { id: 2, start_ms: 50_000, end_ms: 60_000, downloadable: true },
    { id: 3, start_ms: 100_000, end_ms: 110_000, downloadable: true },
  ];
  const sentence = {
    id: 101,
    start_ms: 10_000,
    end_ms: 12_000,
    source_ranges: [[10_000, 12_000]],
    text: "次は新得です。",
    downloadable: true,
  };
  const click = vi.fn();

  async function openPanel({
    verified = true,
    autoVolume = false,
    loaded = true,
    waveform = quietStereo,
  } = {}) {
    click.mockReset();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(click);
    request.mockReset().mockImplementation((path: string) => {
      if (path.endsWith("/exports")) return Promise.resolve({ data: { token: "t" } });
      if (path.includes("view=material_ranges"))
        return Promise.resolve({ data: { materials: ranges } });
      if (path.includes("/spans?"))
        return Promise.resolve({
          data: {
            materials: ranges.map((range) => ({
              ...range,
              source_ranges: [[range.start_ms, range.end_ms]],
              text: `素材${range.id}`,
              sentences: [],
            })),
            sentences: [sentence, { ...sentence, id: 102, text: "お忘れ物です。" }],
            next_page: null,
          },
        });
      return Promise.resolve({
        data: [{ ...runs(120_000).data[0], source_verified: verified }],
      });
    });
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <SelectionPanel
          autoVolume={autoVolume}
          waveform={loaded ? waveform : undefined}
        />
      </QueryClientProvider>,
    );
    await screen.findByRole("button", { name: /次は新得です。/ });
    if (verified) await screen.findByText(/3\/3件/);
  }
  const openDialog = () => {
    fireEvent.click(screen.getByRole("button", { name: "設定を開く" }));
    return within(screen.getByRole("dialog", { name: "ダウンロード" }));
  };
  const submit = (dialog: ReturnType<typeof openDialog>) =>
    fireEvent.click(dialog.getByRole("button", { name: "ダウンロード" }));
  const exported = () =>
    request.mock.calls
      .filter(([path]) => String(path).endsWith("/exports"))
      .map(([, options]) => (options as { body: unknown }).body);

  it("3択だけを出し、チェックに関係なくすべての素材を余白付きでつなげる", async () => {
    await openPanel();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "0:50.0からの素材をダウンロードする" }),
    );
    const dialog = openDialog();
    expect(
      within(dialog.getByRole("group", { name: "ダウンロードする範囲" }))
        .getAllByRole("radio")
        .map((radio) => radio.closest("label")?.textContent),
    ).toEqual([
      "元の音声無音区間も含めた音声全体2:00.0",
      "すべての素材全素材を1つに結合3件・0:36.0",
      "選択した素材チェックした素材を結合2件・0:24.0",
    ]);
    expect(dialog.getByRole("radio", { name: /選択した素材/ })).toBeChecked();
    fireEvent.click(dialog.getByRole("radio", { name: /すべての素材/ }));
    submit(dialog);
    await waitFor(() =>
      expect(exported()).toEqual([
        {
          span_ids: [1, 2, 3],
          selection: "materials",
          before_ms: 1000,
          after_ms: 1000,
        },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole("radio")).toBeNull());
  });

  it("元の音声は余白を使わず、加工指定が無ければ元のファイルをそのままダウンロードする", async () => {
    await openPanel();
    const dialog = openDialog();
    fireEvent.change(dialog.getByLabelText("前の余白（秒）"), {
      target: { value: "2.5" },
    });
    fireEvent.click(dialog.getByRole("radio", { name: /元の音声/ }));
    expect(dialog.queryByLabelText(/余白/)).toBeNull();
    expect(dialog.getByRole("switch")).toBeEnabled();
    expect(
      dialog.getByRole("radio", { name: "元のチャンネル構成を維持" }),
    ).toBeChecked();
    // 切り替えて戻しても、入力した余白は残る。
    fireEvent.click(dialog.getByRole("radio", { name: /すべての素材/ }));
    expect(dialog.getByLabelText("前の余白（秒）")).toHaveValue(2.5);
    // 余白が正しくなくても、使わない元の音声はダウンロードできる。
    fireEvent.change(dialog.getByLabelText("前の余白（秒）"), {
      target: { value: "31" },
    });
    expect(dialog.getByRole("button", { name: "ダウンロード" })).toBeDisabled();
    fireEvent.click(dialog.getByRole("radio", { name: /元の音声/ }));
    submit(dialog);
    await waitFor(() => expect(downloadDriveItem).toHaveBeenCalledWith(9, 1793));
    await waitFor(() => expect(screen.queryByRole("radio")).toBeNull());
    expect(exported()).toEqual([]);
  });

  it("元の音声にも音量とチャンネルの加工を適用し、余白は送らない", async () => {
    await openPanel({ autoVolume: true });
    const dialog = openDialog();
    fireEvent.click(dialog.getByRole("radio", { name: /元の音声/ }));
    expect(dialog.queryByLabelText(/余白/)).toBeNull();
    expect(dialog.getByRole("switch")).toBeChecked();
    fireEvent.click(dialog.getByRole("radio", { name: "ステレオ" }));
    fireEvent.click(dialog.getByRole("radio", { name: "左チャンネル（L）" }));
    submit(dialog);
    await waitFor(() =>
      expect(exported()).toEqual([
        {
          span_ids: [],
          selection: "source",
          before_ms: 0,
          after_ms: 0,
          gain_db: 12.98,
          channel_output: "stereo",
          channel_use: "left",
        },
      ]),
    );
    expect(downloadDriveItem).not.toHaveBeenCalled();
  });

  it("音量とチャンネルを指定して書き出し、次に開いたときは初期値に戻す", async () => {
    await openPanel();
    let dialog = openDialog();
    const volume = () => dialog.getByRole("switch", { name: "音量を自動調整する" });
    expect(volume()).not.toBeChecked();
    fireEvent.click(volume());
    // 元の構成のままでも、使うチャンネルの選択肢を無効状態で示す。
    expect(
      dialog.getByRole("radio", { name: "元のチャンネル構成を維持" }),
    ).toBeChecked();
    const channels = within(dialog.getByRole("group", { name: "使用するチャンネル" }));
    expect(channels.getAllByRole("radio")).toHaveLength(3);
    channels.getAllByRole("radio").forEach((radio) => expect(radio).toBeDisabled());
    fireEvent.click(dialog.getByRole("radio", { name: "ステレオ" }));
    channels.getAllByRole("radio").forEach((radio) => expect(radio).toBeEnabled());
    expect(dialog.getByRole("radio", { name: "左右両方" })).toBeChecked();
    fireEvent.click(dialog.getByRole("radio", { name: "左チャンネル（L）" }));
    submit(dialog);
    await waitFor(() =>
      expect(exported()).toEqual([
        {
          span_ids: [1, 2, 3],
          selection: "materials",
          before_ms: 1000,
          after_ms: 1000,
          gain_db: 12.98,
          channel_output: "stereo",
          channel_use: "left",
        },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    dialog = openDialog();
    expect(volume()).not.toBeChecked();
    expect(
      dialog.getByRole("radio", { name: "元のチャンネル構成を維持" }),
    ).toBeChecked();
  });

  it("元の構成に戻すと、選んでいた側を送らない", async () => {
    await openPanel();
    const dialog = openDialog();
    fireEvent.click(dialog.getByRole("radio", { name: "モノラル" }));
    const right = dialog.getByRole("radio", { name: "右チャンネル（R）" });
    expect(right).toBeEnabled();
    fireEvent.click(right);
    fireEvent.click(dialog.getByRole("radio", { name: "元のチャンネル構成を維持" }));
    expect(right).toBeDisabled();
    fireEvent.click(dialog.getByRole("radio", { name: "モノラル" }));
    expect(right).toBeEnabled();
    expect(right).toBeChecked();
    fireEvent.click(dialog.getByRole("radio", { name: "元のチャンネル構成を維持" }));
    submit(dialog);
    await waitFor(() => expect(exported()).toHaveLength(1));
    expect(exported()[0]).not.toHaveProperty("channel_output");
    expect(exported()[0]).not.toHaveProperty("channel_use");
  });

  it("モノラルの音声では、使うチャンネルを選ばせない", async () => {
    await openPanel({ waveform: quiet });
    const dialog = openDialog();
    fireEvent.click(dialog.getByRole("radio", { name: "ステレオ" }));
    expect(dialog.queryByRole("group", { name: "使用するチャンネル" })).toBeNull();
    submit(dialog);
    await waitFor(() =>
      expect(exported()[0]).toMatchObject({
        channel_output: "stereo",
        channel_use: "both",
      }),
    );
  });

  it("3チャンネル以上の音声では、左右両方ではなくすべてのチャンネルを使うと示す", async () => {
    await openPanel({
      waveform: {
        ...quiet,
        channels: Array.from({ length: 6 }, () => Float32Array.of(0.1)),
      },
    });
    const dialog = openDialog();
    fireEvent.click(dialog.getByRole("radio", { name: "ステレオ" }));
    expect(dialog.getByRole("radio", { name: "すべてのチャンネル" })).toBeChecked();
    expect(dialog.queryByRole("radio", { name: "左右両方" })).toBeNull();
  });

  it("波形を読み終えるまでは、音量を調整できない", async () => {
    await openPanel({ loaded: false });
    expect(
      openDialog().getByRole("switch", { name: "音量を自動調整する" }),
    ).toBeDisabled();
  });

  it("開くたびに、チェックの有無から初期の範囲を決める", async () => {
    await openPanel();
    let dialog = openDialog();
    fireEvent.click(dialog.getByRole("radio", { name: /元の音声/ }));
    fireEvent.click(dialog.getByRole("button", { name: "キャンセル" }));
    fireEvent.click(screen.getByRole("button", { name: "全解除" }));
    dialog = openDialog();
    expect(dialog.getByRole("radio", { name: /選択した素材/ })).toBeDisabled();
    expect(dialog.getByRole("radio", { name: /すべての素材/ })).toBeChecked();
    fireEvent.click(dialog.getByRole("button", { name: "キャンセル" }));
    fireEvent.click(screen.getByRole("button", { name: "全選択" }));
    expect(openDialog().getByRole("radio", { name: /選択した素材/ })).toBeChecked();
  });

  it("元音声の確認情報が無ければ、元の音声だけを選べる", async () => {
    await openPanel({ verified: false });
    const dialog = openDialog();
    expect(dialog.getByRole("radio", { name: /元の音声/ })).toBeChecked();
    expect(dialog.getByRole("radio", { name: /すべての素材/ })).toBeDisabled();
    expect(dialog.getByRole("radio", { name: /選択した素材/ })).toBeDisabled();
    expect(dialog.getByRole("switch")).toBeDisabled();
    expect(dialog.getByRole("radio", { name: "モノラル" })).toBeDisabled();
    expect(dialog.getByRole("radio", { name: "ステレオ" })).toBeDisabled();
    submit(dialog);
    await waitFor(() => expect(downloadDriveItem).toHaveBeenCalledWith(9, 1793));
    expect(exported()).toEqual([]);
  });

  it("元の音声を取得できなければ、ダイアログを閉じずに理由を出す", async () => {
    downloadDriveItem.mockRejectedValue(new Error("ファイルが見つかりません"));
    await openPanel();
    const dialog = openDialog();
    fireEvent.click(dialog.getByRole("radio", { name: /元の音声/ }));
    submit(dialog);
    expect(await dialog.findByRole("alert")).toHaveTextContent(
      "ファイルが見つかりません",
    );
  });

  it("文章のダウンロードは選んだ文章だけに出し、範囲の代わりに文章を示した共通の設定を開く", async () => {
    await openPanel({ autoVolume: true });
    const name = "この文章をダウンロード";
    expect(screen.queryByRole("button", { name })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /お忘れ物です。/ }));
    const button = screen.getByRole("button", { name });
    expect(button.closest("li")).toHaveTextContent("お忘れ物です。");
    fireEvent.click(button);
    let dialog = within(screen.getByRole("dialog", { name: "ダウンロード" }));
    expect(dialog.queryByRole("radio", { name: /素材|元の音声/ })).toBeNull();
    expect(dialog.getByText("お忘れ物です。")).toBeVisible();
    fireEvent.change(dialog.getByLabelText("前の余白（秒）"), {
      target: { value: "0.5" },
    });
    submit(dialog);
    await waitFor(() =>
      expect(exported()).toEqual([
        {
          span_ids: [102],
          selection: "sentences",
          before_ms: 500,
          after_ms: 0,
          gain_db: 12.98,
        },
      ]),
    );
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // 文章の余白は開くたびに 0 に戻り、素材の余白には影響しない。失敗しても設定は閉じない。
    request.mockRejectedValue(new Error("切り出せません"));
    fireEvent.click(button);
    dialog = within(screen.getByRole("dialog", { name: "ダウンロード" }));
    expect(dialog.getByLabelText("前の余白（秒）")).toHaveValue(0);
    submit(dialog);
    expect(await dialog.findByRole("alert")).toHaveTextContent("切り出せません");
    fireEvent.click(dialog.getByRole("button", { name: "キャンセル" }));
    dialog = openDialog();
    expect(dialog.queryByRole("alert")).toBeNull();
    expect(dialog.getByLabelText("前の余白（秒）")).toHaveValue(1);
  });
});

it("文章の本文をその場で編集し、編集履歴の差分からAIの出力に戻す", async () => {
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
    await screen.findByRole("button", { name: /次は新得です。/ });
    // 編集・編集履歴は各文章の右のアイコン（ツールチップとラベル付き）から開く。
    const edit = screen.getByRole("button", { name: "編集" });
    expect(edit).toHaveAttribute("title", "編集");
    fireEvent.click(edit);
    expect(edit).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "編集履歴" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    // 編集中は本文をテキスト欄だけに出し、同じ本文を重ねて出さない。
    const editor = screen.getByRole("textbox", { name: "0:01.0からの本文" });
    expect(editor).toHaveValue("次は新得です。");
    expect(screen.queryByRole("button", { name: /次は新得です。/ })).toBeNull();
    expect(editor.closest("li")).toHaveAttribute("data-open", "true");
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
    expect(screen.getByText(/編集済み/)).toBeVisible();
    // 編集履歴は求めたときだけ開く。
    expect(screen.queryByRole("list", { name: "編集履歴" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "編集履歴" }));
    const list = await screen.findByRole("list", { name: "編集履歴" });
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
    expect(within(original).getByText("AIの初期出力")).toHaveAttribute(
      "data-origin",
      "ai",
    );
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

describe("モデルの途中の出力", () => {
  type Role = "member" | "organization_admin" | "system_admin";

  async function openHistory(
    role: Role,
    rawText?: string,
    textModelText?: string,
    readOnly = false,
  ) {
    request.mockReset().mockResolvedValue({
      data: {
        sentence_id: 101,
        head: 1,
        original: { text: "次は新得です。", start_ms: 1000, end_ms: 3000 },
        ...(rawText === undefined ? {} : { raw_text: rawText }),
        ...(textModelText === undefined ? {} : { text_model_text: textModelText }),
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
      },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <AuthContext.Provider
        value={{
          status: "authenticated",
          user: {
            id: 1,
            email: "user@example.test",
            name: "User",
            role,
            system_admin: role === "system_admin",
            suspended: false,
            organization: { id: 9, name: "映像制作部" },
            memberships: [],
          },
          error: null,
          isLoading: false,
          isAuthenticated: true,
          retryAuthCheck: () => {},
        }}
      >
        <QueryClientProvider client={client}>
          <ul>
            <SentenceRow
              entry={{
                id: 101,
                start_ms: 1000,
                end_ms: 3000,
                source_ranges: [[1000, 3000]],
                text: "次は新得に停まります。",
                revision: 1,
                downloadable: true,
              }}
              path="/revisions"
              readOnly={readOnly}
              selected={false}
              playing={false}
              selectable
              onSelect={() => {}}
              onSaved={() => {}}
            />
          </ul>
        </QueryClientProvider>
      </AuthContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "編集履歴" }));
    return within(await screen.findByRole("list", { name: "編集履歴" })).getAllByRole(
      "listitem",
    );
  }

  it("システム管理者には新しい順の最後に、独立した閲覧専用の項目として表示する", async () => {
    const [latest, original, raw, ...rest] = await openHistory(
      "system_admin",
      "次は心得です。",
    );
    expect(rest).toHaveLength(0);
    expect(within(latest).getByText("第1版")).toBeVisible();
    expect(raw.parentElement).toBe(latest.parentElement);
    expect(within(raw).getByText("文字起こしモデルの生出力")).toBeVisible();
    expect(within(raw).getByText("次は心得です。")).toBeVisible();
    expect(within(raw).queryByRole("button")).toBeNull();
    expect(within(original).getByText("AIの初期出力")).toBeVisible();
    expect(
      within(original).getByRole("button", { name: "この版に戻す" }),
    ).toBeVisible();
  });

  it("閲覧だけのときは、履歴とモデルの出力を表示し、編集と復元を出さない", async () => {
    const items = await openHistory(
      "system_admin",
      "次は心得です。",
      "次は信徳です。",
      true,
    );
    expect(items).toHaveLength(4);
    expect(within(items[3]).getByText("次は心得です。")).toBeVisible();
    expect(screen.queryByRole("button", { name: "編集" })).toBeNull();
    expect(screen.queryByRole("button", { name: "この版に戻す" })).toBeNull();
  });

  it("文章生成モデルの補正結果は、AIの初期出力と生出力の間に閲覧専用で表示する", async () => {
    const items = await openHistory("system_admin", "次は心得です。", "次は信徳です。");
    expect(
      items
        .slice(1)
        .map((item) => [
          item.querySelector(".audio-transcript-history-badge")?.textContent,
          item.querySelector("p")?.textContent,
        ]),
    ).toEqual([
      ["AIの初期出力", "次は新得です。"],
      ["文章生成モデルの補正結果", "次は信徳です。"],
      ["文字起こしモデルの生出力", "次は心得です。"],
    ]);
    expect(within(items[2]).getByText("閲覧専用")).toBeVisible();
    expect(within(items[2]).queryByRole("button")).toBeNull();
  });

  it.each([
    ["生出力を取得できない", undefined],
    ["生出力が空", ""],
  ])("%sときは表示しない", async (_name, rawText) => {
    const items = await openHistory("system_admin", rawText);
    expect(items).toHaveLength(2);
    expect(screen.queryByText("文字起こしモデルの生出力")).toBeNull();
    expect(within(items[1]).getByText("AIの初期出力")).toBeVisible();
  });

  // API は返さないが、直前までシステム管理者が使っていたタブのキャッシュには残っていることがある。
  it.each<[string, Role, string | undefined]>([
    ["メンバー", "member", undefined],
    ["組織管理者", "organization_admin", undefined],
    ["メンバー（キャッシュに生出力あり）", "member", "次は心得です。"],
    ["組織管理者（キャッシュに生出力あり）", "organization_admin", "次は心得です。"],
  ])("%sには表示せず、編集と復元は従来どおり使える", async (_name, role, rawText) => {
    // 文章生成モデルの補正結果も同じ条件で隠す。
    const items = await openHistory(role, rawText, rawText && "次は信徳です。");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("第1版")).toBeVisible();
    expect(within(items[1]).getByText("AIの初期出力")).toBeVisible();
    expect(screen.queryByText("文字起こしモデルの生出力")).toBeNull();
    expect(screen.queryByText(/心得|信徳/)).toBeNull();
    expect(screen.getByRole("button", { name: "編集" })).toBeEnabled();
    fireEvent.click(within(items[1]).getByRole("button", { name: "この版に戻す" }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        "/revisions",
        expect.objectContaining({
          method: "POST",
          body: { restore_revision: 0, base_revision: 1 },
        }),
      ),
    );
  });
});
