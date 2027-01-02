import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api/errors";
import { ToastProvider } from "../components/ToastProvider";
import { UploadObservation } from "./uploadObservation";
import { DrivePage } from "./DrivePage";

type UploadFileInput = {
  organizationId: number | null;
  file: File;
  name: string;
  parentId: number | null;
  nameConflictAction?: "auto_rename";
  operationId?: string;
  clientUploadId?: string;
  onProgress?: (progress: { loaded: number; total?: number; percent?: number }) => void;
};

type CreateDirectoryInput = {
  organizationId: number | null;
  name: string;
  parentId: number | null;
  uploadSessionId?: string;
};

const mocks = vi.hoisted(() => ({
  fetchDriveItems: vi.fn(),
  fetchAudioJobs: vi.fn(),
  queueAudioJobs: vi.fn(),
  completeBrowserVad: vi.fn(),
  detectBrowserSpeech: vi.fn(),
  transcribeInBrowser: vi.fn(),
  fetchDriveAudioAnalyses: vi.fn(),
  requestDriveAudioAnalysis: vi.fn(),
  retryAudioCollection: vi.fn(),
  cancelAudioQuotaWait: vi.fn(),
  retryAudioTranscription: vi.fn(),
  transitionBrowserRun: vi.fn(),
  fetchDriveItem: vi.fn(),
  fetchTrash: vi.fn(),
  uploadFile: vi.fn<(input: UploadFileInput) => Promise<unknown>>(),
  uploadPolicy: vi.fn(),
  resolveForcedMp3: vi.fn(),
  handleMp3Rejection: vi.fn(),
  encodeMp3: vi.fn(),
  checkDriveItemName: vi.fn(),
  searchDriveItems: vi.fn(),
  bulkMove: vi.fn(),
  bulkPurge: vi.fn(),
  bulkRestore: vi.fn(),
  bulkRestorePreview: vi.fn(),
  moveDriveItem: vi.fn(),
  createExternalShare: vi.fn(),
  regenerateExternalSharePassword: vi.fn(),
  createDirectory: vi.fn<(input: CreateDirectoryInput) => Promise<unknown>>(),
  purgeDriveItem: vi.fn(),
  deleteDriveItem: vi.fn(),
  restorePreview: vi.fn(),
  restoreDriveItem: vi.fn(),
  downloadDriveItem: vi.fn(),
}));

vi.mock("../organization/uploadPolicy", () => ({
  useOrganizationUploadPolicy: mocks.uploadPolicy,
  useForcedMp3Policy: () => ({
    resolve: mocks.resolveForcedMp3,
    handleRejection: mocks.handleMp3Rejection,
  }),
}));
vi.mock("./mp3Encoding", async (original) => ({
  ...(await original<typeof import("./mp3Encoding")>()),
  encodeUploadMp3: mocks.encodeMp3,
}));

vi.mock("./api", () => ({
  driveKeys: {
    all: (organizationId: number | null) => ["drive-items", organizationId] as const,
    list: (organizationId: number | null, parentId: number | null) =>
      ["drive-items", organizationId, "list", { parentId }] as const,
    detail: (organizationId: number | null, id: number) =>
      ["drive-items", organizationId, "detail", id] as const,
    trash: (organizationId: number | null) =>
      ["drive-items", organizationId, "trash"] as const,
  },
  fetchDriveItems: mocks.fetchDriveItems,
  fetchDriveItem: mocks.fetchDriveItem,
  fetchTrash: mocks.fetchTrash,
  uploadFile: mocks.uploadFile,
  checkDriveItemName: mocks.checkDriveItemName,
  searchDriveItems: mocks.searchDriveItems,
  bulkDelete: vi.fn(),
  bulkDownload: vi.fn(),
  bulkMove: mocks.bulkMove,
  bulkPurge: mocks.bulkPurge,
  bulkRestore: mocks.bulkRestore,
  bulkRestorePreview: mocks.bulkRestorePreview,
  createDirectory: mocks.createDirectory,
  deleteDriveItem: mocks.deleteDriveItem,
  purgeDriveItem: mocks.purgeDriveItem,
  downloadDriveItem: mocks.downloadDriveItem,
  previewUrl: vi.fn((_organizationId: number | null, id: number) => `/preview/${id}`),
  thumbnailUrl: vi.fn(
    (_organizationId: number | null, id: number) => `/thumbnail/${id}`,
  ),
  renameDriveItem: vi.fn(),
  moveDriveItem: mocks.moveDriveItem,
  restoreDriveItem: mocks.restoreDriveItem,
  restorePreview: mocks.restorePreview,
  normalizeRestorePreview: (value: unknown) => value,
  streamUrl: vi.fn((_organizationId: number | null, id: number) => `/stream/${id}`),
}));

vi.mock("../externalShares/api", () => ({
  createExternalShare: mocks.createExternalShare,
  regenerateExternalSharePassword: mocks.regenerateExternalSharePassword,
}));

vi.mock("../aiMaterials/audioJobs", async (original) => ({
  ...(await original<typeof import("../aiMaterials/audioJobs")>()),
  fetchAudioJobs: mocks.fetchAudioJobs,
  queueAudioJobs: mocks.queueAudioJobs,
  completeBrowserVad: mocks.completeBrowserVad,
  retryAudioCollection: mocks.retryAudioCollection,
  cancelAudioQuotaWait: mocks.cancelAudioQuotaWait,
  retryAudioTranscription: mocks.retryAudioTranscription,
  transitionBrowserRun: mocks.transitionBrowserRun,
}));

vi.mock("../aiMaterials/browserVad", () => ({
  detectBrowserSpeech: mocks.detectBrowserSpeech,
}));

vi.mock("../aiMaterials/browserTranscription", async (original) => ({
  ...(await original<typeof import("../aiMaterials/browserTranscription")>()),
  transcribeInBrowser: mocks.transcribeInBrowser,
}));

vi.mock("../aiMaterials/driveAudioAnalysisApi", async (original) => ({
  ...(await original<typeof import("../aiMaterials/driveAudioAnalysisApi")>()),
  fetchDriveAudioAnalyses: mocks.fetchDriveAudioAnalyses,
  requestDriveAudioAnalysis: mocks.requestDriveAudioAnalysis,
}));

describe("DrivePage drag and drop upload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.uploadPolicy.mockReturnValue({ data: { force_mp3_uploads: false } });
    mocks.resolveForcedMp3.mockReset().mockResolvedValue(false);
    mocks.encodeMp3.mockReset();
    localStorage.removeItem("drive-audio-settings:13:undefined");
    for (const key of Object.keys(localStorage))
      if (key.startsWith("drive-audio-dismissed-failures:"))
        localStorage.removeItem(key);
    mocks.fetchDriveAudioAnalyses.mockResolvedValue({
      data: [],
      available: { browser_transcription: true },
    });
    mocks.fetchDriveItems.mockResolvedValue([]);
    mocks.fetchDriveItem.mockResolvedValue({
      id: 42,
      parent_id: null,
      name: "Reports",
      item_type: "directory",
    });
    mocks.fetchTrash.mockResolvedValue([]);
    mocks.uploadFile.mockImplementation((input) => {
      input.onProgress?.({
        loaded: input.file.size,
        total: input.file.size,
        percent: 100,
      });
      return Promise.resolve({
        id: 1,
        parent_id: 42,
        name: "report",
        item_type: "file",
      });
    });
    mocks.checkDriveItemName.mockResolvedValue({
      available: true,
      name: "report",
      filename: "report.txt",
      parent_id: 42,
      extension: "txt",
      conflict: null,
    });
    mocks.searchDriveItems.mockResolvedValue({
      data: [],
      meta: { current_page: 1, per_page: 50, total_pages: 0, total_count: 0 },
    });
    mocks.bulkMove.mockResolvedValue({ message: "移動しました" });
    mocks.bulkRestore.mockResolvedValue({ message: "復元しました" });
    mocks.restorePreview.mockResolvedValue(restorePreviewResponse());
    mocks.bulkRestorePreview.mockResolvedValue(restorePreviewResponse());
    mocks.moveDriveItem.mockResolvedValue({
      data: { id: 1, parent_id: 2, name: "moved", item_type: "file" },
    });
    mocks.createExternalShare.mockResolvedValue({
      id: 12,
      name: "公開",
      share_url: "https://front.example/share/raw-token",
      folder_share_mode: "snapshot",
      allow_download: true,
      allow_bulk_download: true,
      password_required: false,
    });
    mocks.regenerateExternalSharePassword.mockResolvedValue({
      id: 12,
      name: "公開",
      folder_share_mode: "snapshot",
      allow_download: true,
      allow_bulk_download: true,
      password_required: true,
      generated_password: "N3wPassw0rdValue",
    });
    mocks.purgeDriveItem.mockResolvedValue({ message: "完全削除しました" });
    mocks.downloadDriveItem.mockResolvedValue(undefined);
    mocks.restoreDriveItem.mockResolvedValue({
      id: 77,
      parent_id: 42,
      name: "trashed",
      extension: "txt",
      item_type: "file",
    });
    mocks.createDirectory.mockImplementation(({ name, parentId }) =>
      Promise.resolve({
        id: name === "素材" ? 100 : 101,
        parent_id: parentId,
        name,
        item_type: "directory",
      }),
    );
    HTMLDialogElement.prototype.showModal = vi.fn(function showModal(
      this: HTMLDialogElement,
    ) {
      this.open = true;
    });
    HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) {
      this.open = false;
    });
  });

  it("checks the converted filename and uploads only MP3 when required", async () => {
    mocks.uploadPolicy.mockReturnValue({ data: { force_mp3_uploads: true } });
    mocks.resolveForcedMp3.mockResolvedValue(true);
    const wav = new File(["wav"], "recording.WAV", { type: "audio/wav" });
    const mp3 = new File(["mp3"], "recording.mp3", { type: "audio/mpeg" });
    mocks.encodeMp3.mockResolvedValue(mp3);
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([wav]),
    });
    await waitFor(() =>
      expect(mocks.uploadFile).toHaveBeenCalledWith(
        expect.objectContaining({ file: mp3, name: "recording" }),
      ),
    );
    expect(mocks.checkDriveItemName).toHaveBeenCalledWith(
      expect.objectContaining({ extension: "mp3" }),
    );
    expect(mocks.encodeMp3).toHaveBeenCalledTimes(1);
  });

  it("reports a name conflict before converting", async () => {
    mocks.uploadPolicy.mockReturnValue({ data: { force_mp3_uploads: true } });
    mocks.resolveForcedMp3.mockResolvedValue(true);
    mocks.checkDriveItemName.mockResolvedValueOnce({
      available: false,
      filename: "recording.mp3",
      conflict: {
        suggested_name: "recording（1）",
        suggested_filename: "recording（1）.mp3",
      },
    });
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([new File(["wav"], "recording.wav")]),
    });
    await screen.findAllByDisplayValue("recording（1）");
    expect(mocks.checkDriveItemName).toHaveBeenCalledWith(
      expect.objectContaining({ extension: "mp3" }),
    );
    expect(mocks.encodeMp3).not.toHaveBeenCalled();
    expect(mocks.uploadFile).not.toHaveBeenCalled();
  });

  it("records a failed conversion separately from a network failure", async () => {
    const finish = vi.spyOn(UploadObservation.prototype, "finish");
    mocks.uploadPolicy.mockReturnValue({ data: { force_mp3_uploads: true } });
    mocks.resolveForcedMp3.mockResolvedValue(true);
    mocks.encodeMp3.mockRejectedValue(new Error("MP3変換失敗"));
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([new File(["wav"], "recording.wav")]),
    });
    await waitFor(() =>
      expect(finish).toHaveBeenCalledWith(expect.anything(), 0, "mp3_encoding_failed"),
    );
    finish.mockRestore();
  });

  it("uploads FLAC unchanged while MP3 is forced", async () => {
    mocks.uploadPolicy.mockReturnValue({ data: { force_mp3_uploads: true } });
    mocks.resolveForcedMp3.mockResolvedValue(true);
    const flac = new File(["fLaC"], "recording.flac", { type: "audio/flac" });
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([flac]),
    });
    await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(1));
    expect(mocks.uploadFile.mock.lastCall?.[0].file).toBe(flac);
    expect(mocks.checkDriveItemName).toHaveBeenCalledWith(
      expect.objectContaining({ extension: "flac" }),
    );
    expect(mocks.encodeMp3).not.toHaveBeenCalled();
  });

  it("does not upload a WAV while the policy cannot be confirmed", async () => {
    mocks.uploadPolicy.mockReturnValue({ data: undefined });
    mocks.resolveForcedMp3.mockRejectedValue(new Error("設定を確認できません"));
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([new File(["wav"], "recording.wav")]),
    });
    await waitFor(() =>
      expect(screen.getAllByText(/設定を確認できません/).length).toBeGreaterThan(0),
    );
    expect(mocks.encodeMp3).not.toHaveBeenCalled();
    expect(mocks.uploadFile).not.toHaveBeenCalled();
  });

  it("does not upload a WAV if required encoding fails", async () => {
    mocks.uploadPolicy.mockReturnValue({ data: { force_mp3_uploads: true } });
    mocks.resolveForcedMp3.mockResolvedValue(true);
    mocks.encodeMp3.mockRejectedValue(new Error("MP3変換失敗"));
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([new File(["wav"], "recording.wav")]),
    });
    await waitFor(() => expect(mocks.encodeMp3).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getAllByText(/MP3変換失敗/).length).toBeGreaterThan(0),
    );
    expect(mocks.uploadFile).not.toHaveBeenCalled();
  });

  it("uploads dropped files to the current folder and refreshes the list", async () => {
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const file = new File(["content"], "report.pdf", { type: "application/pdf" });
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([file]),
    });

    await waitFor(() => {
      expect(mocks.uploadFile.mock.calls[0]?.[0]).toMatchObject({
        file,
        name: "report",
        parentId: 42,
      });
    });
    await waitFor(() => {
      expect(mocks.fetchDriveItems).toHaveBeenCalledTimes(2);
    });
  });

  it("shows a session expired state without retry for list authorization errors", async () => {
    mocks.fetchDriveItems.mockRejectedValue(
      new ApiError(401, "ログインが必要です。", [], undefined, "/api/v1/drive_items"),
    );

    renderDrivePage("/drive");

    expect(
      await screen.findByRole("heading", {
        name: "セッションの有効期限が切れました",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("再度ログインしてください。")).toBeInTheDocument();
    expect(screen.queryByText("ログインが必要です。")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "再試行" })).not.toBeInTheDocument();
  });

  it("uses the same upload path for file input selection", async () => {
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const file = new File(["content"], "selected.txt", { type: "text/plain" });
    fireEvent.change(fileInput(container), { target: { files: [file] } });

    await waitFor(() => {
      expect(mocks.uploadFile.mock.calls[0]?.[0]).toMatchObject({
        file,
        name: "selected",
        parentId: 42,
      });
    });
    expect(mocks.checkDriveItemName).toHaveBeenCalledWith({
      organizationId: null,
      name: "selected",
      itemType: "file",
      parentId: 42,
      extension: "txt",
    });
  });

  it("checks the name before uploading and opens the conflict dialog without sending the file", async () => {
    mocks.checkDriveItemName.mockResolvedValueOnce({
      available: false,
      name: "report",
      filename: "report.pdf",
      parent_id: 42,
      extension: "pdf",
      conflict: {
        field: "name",
        conflicting_name: "report.pdf",
        duplicate_kind: "name",
        suggested_name: "report（1）",
        suggested_filename: "report（1）.pdf",
      },
    });
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const file = new File(["content"], "report.pdf", { type: "application/pdf" });
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([file]),
    });

    expect(await screen.findByText("名前の重複")).toBeInTheDocument();
    expect(mocks.checkDriveItemName).toHaveBeenCalledWith({
      organizationId: null,
      name: "report",
      itemType: "file",
      parentId: 42,
      extension: "pdf",
    });
    expect(mocks.uploadFile).not.toHaveBeenCalled();
  });

  it("uploads multiple dropped files sequentially", async () => {
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const first = new File(["a"], "first.txt", { type: "text/plain" });
    const second = new File(["b"], "second.txt", { type: "text/plain" });
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([first, second]),
    });

    await waitFor(() => {
      expect(mocks.uploadFile).toHaveBeenCalledTimes(2);
    });
    expect(mocks.uploadFile.mock.calls[0]?.[0].file).toBe(first);
    expect(mocks.uploadFile.mock.calls[1]?.[0].file).toBe(second);
  });

  it("uploads every file in a dropped folder when directory entries are returned in chunks", async () => {
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const files = Array.from(
      { length: 101 },
      (_, index) =>
        new File([`content-${index}`], `clip-${index}.txt`, { type: "text/plain" }),
    );
    // このテストでは進捗表示を検証しないため、再描画を増やさずAPIの完了だけを明示する。
    mocks.uploadFile.mockImplementation(() => Promise.resolve({ id: 1 }));
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithDirectory("素材", files),
    });

    await waitFor(() => {
      expect(mocks.uploadFile).toHaveBeenCalledTimes(101);
    });
    expect(mocks.uploadFile.mock.calls[0]?.[0]).toMatchObject({
      file: files[0],
      name: "clip-0",
      parentId: 100,
    });
    expect(mocks.uploadFile.mock.calls[100]?.[0]).toMatchObject({
      file: files[100],
      name: "clip-100",
      parentId: 100,
    });
  });

  it("keeps a dropped folder batch scanning until directory traversal finishes", async () => {
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const file = new File(["content"], "clip.txt", { type: "text/plain" });
    const transfer = deferredDirectoryDataTransfer("素材", [file]);
    fireEvent.drop(driveDropTarget(container), { dataTransfer: transfer.dataTransfer });

    expect(await screen.findByText("ファイルを確認しています")).toBeInTheDocument();
    expect(screen.getByText("0件検出済み")).toBeInTheDocument();
    expect(
      screen.queryByText(/アップロード処理が完了しました/),
    ).not.toBeInTheDocument();
    expect(mocks.uploadFile).not.toHaveBeenCalled();

    transfer.resolveNextChunk();
    expect(await screen.findByText("1件検出済み")).toBeInTheDocument();
    expect(
      screen.queryByText(/アップロード処理が完了しました/),
    ).not.toBeInTheDocument();
    expect(mocks.uploadFile).not.toHaveBeenCalled();

    transfer.resolveNextChunk();
    await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(1));
  });

  it("marks a folder batch completed only after scanning and every upload result finish", async () => {
    const uploadResolvers: Array<() => void> = [];
    mocks.uploadFile.mockImplementation(
      () =>
        new Promise((resolve) => {
          uploadResolvers.push(() => resolve({ id: 1 }));
        }),
    );
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const files = [
      new File(["a"], "first.txt", { type: "text/plain" }),
      new File(["b"], "second.txt", { type: "text/plain" }),
    ];
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithDirectory("素材", files),
    });

    await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(2));
    expect(screen.getByText("0 / 2 件完了")).toBeInTheDocument();

    uploadResolvers[0]?.();
    await waitFor(() => expect(screen.getByText("1 / 2 件完了")).toBeInTheDocument());
    expect(
      screen.queryByText(/アップロード処理が完了しました/),
    ).not.toBeInTheDocument();

    uploadResolvers[1]?.();
    expect(
      await screen.findByText("2件のアップロード処理が完了しました"),
    ).toBeInTheDocument();
  });

  it("registers every folder file in the batch before completion and continues after one succeeds", async () => {
    const uploadResolvers: Array<() => void> = [];
    mocks.uploadFile.mockImplementation(
      () =>
        new Promise((resolve) => {
          uploadResolvers.push(() => resolve({ id: uploadResolvers.length + 1 }));
        }),
    );
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const files = [
      new File(["a"], "first.txt", { type: "text/plain" }),
      new File(["b"], "second.txt", { type: "text/plain" }),
      new File(["c"], "third.txt", { type: "text/plain" }),
    ];
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithDirectory("素材", files),
    });

    await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(3));
    expect(screen.getByText("0 / 3 件完了")).toBeInTheDocument();

    uploadResolvers[0]?.();
    await waitFor(() => expect(screen.getByText("1 / 3 件完了")).toBeInTheDocument());
    expect(mocks.uploadFile).toHaveBeenCalledTimes(3);
    expect(
      screen.queryByText(/アップロード処理が完了しました/),
    ).not.toBeInTheDocument();

    uploadResolvers[1]?.();
    uploadResolvers[2]?.();
    expect(
      await screen.findByText("3件のアップロード処理が完了しました"),
    ).toBeInTheDocument();
  });

  it("does not reject dropped folders with more than 1000 files", async () => {
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const files = Array.from(
      { length: 1001 },
      (_, index) =>
        new File([`content-${index}`], `large-${index}.txt`, { type: "text/plain" }),
    );
    const transfer = deferredDirectoryDataTransfer("素材", files);
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: transfer.dataTransfer,
    });
    transfer.resolveNextChunk();

    expect(await screen.findByText("1001件検出済み")).toBeInTheDocument();
    expect(mocks.uploadFile).not.toHaveBeenCalled();
    expect(
      screen.queryByText("アップロードできるファイル数の上限を超えています。"),
    ).not.toBeInTheDocument();
  });

  it("refreshes the Drive list and shows completion toast once per folder batch", async () => {
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");
    const initialCurrentFolderFetches = mocks.fetchDriveItems.mock.calls.filter(
      ([, parentId]) => parentId === 42,
    ).length;

    const files = [
      new File(["a"], "first.txt", { type: "text/plain" }),
      new File(["b"], "second.txt", { type: "text/plain" }),
      new File(["c"], "third.txt", { type: "text/plain" }),
    ];
    mocks.uploadFile.mockImplementation(() => Promise.resolve({ id: 1 }));
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithDirectory("素材", files),
    });

    await waitFor(() => {
      expect(screen.getAllByText("3 / 3 件アップロードしました。")).toHaveLength(1);
    });
    const currentFolderFetches = mocks.fetchDriveItems.mock.calls.filter(
      ([, parentId]) => parentId === 42,
    ).length;
    expect(currentFolderFetches).toBe(initialCurrentFolderFetches + 2);
  });

  it("does not call the upload API for non-file drops", async () => {
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: {
        types: ["text/plain"],
        files: [],
        items: [],
      },
    });

    expect(mocks.uploadFile).not.toHaveBeenCalled();
  });

  it("shows and hides the drag overlay", async () => {
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const target = driveDropTarget(container);
    fireEvent.dragEnter(target, {
      dataTransfer: dataTransferWithFiles([
        new File(["content"], "report.pdf", { type: "application/pdf" }),
      ]),
    });

    expect(
      screen.getByText("ここにファイルをドロップしてアップロード"),
    ).toBeInTheDocument();

    fireEvent.dragLeave(target, {
      dataTransfer: dataTransferWithFiles([
        new File(["content"], "report.pdf", { type: "application/pdf" }),
      ]),
    });

    expect(
      screen.queryByText("ここにファイルをドロップしてアップロード"),
    ).not.toBeInTheDocument();
  });

  it("shows an error toast when upload fails", async () => {
    mocks.uploadFile.mockRejectedValueOnce(
      new Error("ファイルサイズが上限を超えています。"),
    );
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([
        new File(["content"], "large.zip", { type: "application/zip" }),
      ]),
    });

    expect(await screen.findByText(/アップロードに失敗しました/)).toBeInTheDocument();
  });

  it("opens a rename-and-retry dialog without copy controls when upload name conflicts", async () => {
    mocks.uploadFile.mockRejectedValueOnce(
      new ApiError(
        409,
        "同じ名前のファイルが存在します。",
        [],
        "duplicate_name",
        "/api/v1/drive_items",
        "name",
        "report.pdf",
        "request-upload-409",
        { suggested_name: "report（1）", suggested_filename: "report（1）.pdf" },
      ),
    );
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const file = new File(["content"], "report.pdf", { type: "application/pdf" });
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([file]),
    });

    expect(await screen.findByText("名前の重複")).toBeInTheDocument();
    expect(
      screen.getAllByText("同じ名前のファイルが存在します。").length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByDisplayValue("report（1）").length).toBeGreaterThan(0);
    expect(screen.queryByText("エラー内容をコピー")).not.toBeInTheDocument();

    mocks.uploadFile.mockResolvedValueOnce({
      id: 4,
      parent_id: 42,
      name: "report（1）",
      item_type: "file",
    });
    fireEvent.click(screen.getByText("名前を変更して再試行"));

    await waitFor(() => {
      expect(mocks.uploadFile.mock.calls[1]?.[0]).toMatchObject({
        file,
        name: "report（1）",
        parentId: 42,
      });
    });
  });

  it("retries a failed upload without adding another queue row", async () => {
    mocks.uploadFile
      .mockRejectedValueOnce(new Error("通信が中断されました。"))
      .mockResolvedValueOnce({
        id: 40,
        parent_id: 42,
        name: "retry",
        item_type: "file",
      });
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const file = new File(["retry"], "retry.txt", { type: "text/plain" });
    fireEvent.drop(driveDropTarget(container), {
      dataTransfer: dataTransferWithFiles([file]),
    });

    expect(
      await screen.findByText("1件のアップロード処理が完了しました"),
    ).toBeInTheDocument();
    const uploadProgress = screen.getByRole("region", { name: "アップロード進捗" });
    fireEvent.click(within(uploadProgress).getByRole("button", { name: "詳細を表示" }));
    expect(container.querySelectorAll(".upload-progress li")).toHaveLength(1);

    fireEvent.click(
      within(screen.getByRole("region", { name: "アップロード進捗" })).getAllByRole(
        "button",
        { name: "再試行" },
      )[0],
    );

    await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(2));
    const completedProgress = screen.getByRole("region", { name: "アップロード進捗" });
    const completedDetails = within(completedProgress).queryByRole("button", {
      name: "詳細を表示",
    });
    if (completedDetails) fireEvent.click(completedDetails);
    expect(container.querySelectorAll(".upload-progress li")).toHaveLength(1);
    expect(mocks.uploadFile.mock.calls[1]?.[0]).toMatchObject({
      file,
      name: "retry",
      parentId: 42,
    });
  });

  describe("アップロードの再試行", () => {
    const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
    const saved = { id: 40, parent_id: 42, name: "retry", item_type: "file" };
    const sentIds = () =>
      mocks.uploadFile.mock.calls.map(([input]) => input.clientUploadId);
    const drop = (container: HTMLElement) =>
      fireEvent.drop(driveDropTarget(container), {
        dataTransfer: dataTransferWithFiles([
          new File(["retry"], "retry.txt", { type: "text/plain" }),
        ]),
      });
    const clickRetry = async () => {
      const progress = await screen.findByRole("region", {
        name: "アップロード進捗",
      });
      if (!within(progress).queryByRole("button", { name: "再試行" }))
        fireEvent.click(
          await within(progress).findByRole("button", { name: "詳細を表示" }),
        );
      fireEvent.click(within(progress).getAllByRole("button", { name: "再試行" })[0]);
    };

    it("応答を失った後は、保存済みの自分のファイルを重複とみなさず、同じIDで送り直す", async () => {
      mocks.uploadFile
        .mockRejectedValueOnce(new Error("アップロードに失敗しました。"))
        .mockRejectedValueOnce(
          new ApiError(409, "処理中です", [], "upload_in_progress"),
        )
        .mockRejectedValueOnce(new ApiError(401, "ログインしてください"))
        .mockResolvedValueOnce(saved);
      const { container } = renderDrivePage("/drive/folder/42");
      await screen.findByText("Reports");
      drop(container);
      await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(1));
      // 1回目の送信は保存されていて、名前を確かめると自分のファイルに当たる。
      mocks.checkDriveItemName.mockResolvedValue({
        available: false,
        name: "retry",
        filename: "retry.txt",
        parent_id: 42,
        extension: "txt",
        conflict: { suggested_name: "retry（1）" },
      });
      await clickRetry();
      await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(2));
      await clickRetry();
      await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(3));
      await clickRetry();
      await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(4));

      const [id] = sentIds();
      expect(id).toMatch(uuid);
      expect(sentIds()).toEqual([id, id, id, id]);
      expect(screen.queryByText("名前を変更して再試行")).not.toBeInTheDocument();
      expect(mocks.checkDriveItemName).toHaveBeenCalledTimes(1);
    });

    it("サーバーが保存を断った後の再試行では、送る前に名前を確かめる", async () => {
      mocks.uploadFile
        .mockRejectedValueOnce(new ApiError(422, "容量不足", [], "storage_limit"))
        .mockResolvedValueOnce(saved);
      const { container } = renderDrivePage("/drive/folder/42");
      await screen.findByText("Reports");
      drop(container);
      await clickRetry();
      await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(2));
      expect(mocks.checkDriveItemName).toHaveBeenCalledTimes(2);
      expect(sentIds()[1]).toBe(sentIds()[0]);
    });

    it("同じファイルを選び直したときは、別のアップロードとして名前から確かめる", async () => {
      mocks.uploadFile
        .mockRejectedValueOnce(new Error("アップロードに失敗しました。"))
        .mockResolvedValueOnce(saved);
      const { container } = renderDrivePage("/drive/folder/42");
      await screen.findByText("Reports");
      drop(container);
      await screen.findByText("1件のアップロード処理が完了しました");
      drop(container);
      await waitFor(() => expect(mocks.uploadFile).toHaveBeenCalledTimes(2));
      const [first, second] = sentIds();
      expect(second).toMatch(uuid);
      expect(second).not.toBe(first);
      expect(mocks.checkDriveItemName).toHaveBeenCalledTimes(2);
    });
  });

  it("restores a single non-conflicting trash item without showing state changed warning", async () => {
    mocks.fetchTrash.mockResolvedValue([
      {
        id: 29,
        parent_id: 42,
        name: "simple",
        item_type: "file",
        extension: "txt",
        deleted_at: "2026-07-23T10:00:00+09:00",
      },
    ]);
    mocks.restorePreview.mockResolvedValueOnce(
      restorePreviewResponse({
        itemId: 29,
        beforeName: "simple.txt",
        afterName: "simple.txt",
        conflictType: "none",
        resolution: "restore",
      }),
    );

    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("simpleを選択"));
    fireEvent.click(screen.getByRole("button", { name: "復元" }));

    await waitFor(() => {
      expect(mocks.restoreDriveItem).toHaveBeenCalledWith(null, 29, "preview-token");
    });
    expect(
      screen.queryByRole("heading", { name: "復元内容の確認" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        "確認後に復元先の状態が変更されました。内容を再確認してください",
      ),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("復元しました。")).toBeInTheDocument();
  });

  it("shows restore preview with before and after names for a single name conflict", async () => {
    mocks.fetchTrash.mockResolvedValue([
      {
        id: 30,
        parent_id: 42,
        name: "conflict",
        item_type: "file",
        extension: "txt",
        deleted_at: "2026-07-23T10:00:00+09:00",
      },
    ]);
    mocks.restorePreview.mockResolvedValueOnce(
      restorePreviewResponse({
        itemId: 30,
        beforeName: "conflict.txt",
        afterName: "conflict (1).txt",
        conflictType: "name_conflict",
      }),
    );
    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("conflictを選択"));
    fireEvent.click(screen.getByRole("button", { name: "復元" }));

    expect(
      await screen.findByRole("heading", { name: "復元内容の確認" }),
    ).toBeInTheDocument();
    expect(screen.getByText("競合 1 件")).toBeInTheDocument();
    expect(screen.getAllByText("conflict.txt").length).toBeGreaterThan(0);
    expect(screen.getByText("conflict (1).txt")).toBeInTheDocument();
    expect(
      screen.getByText("復元先に同名のファイルまたはフォルダーがあります"),
    ).toBeInTheDocument();
  });

  it("updates restore preview immediately when automatic rename is selected", async () => {
    mocks.fetchTrash.mockResolvedValue([
      { id: 31, parent_id: 42, name: "conflict", item_type: "file", extension: "txt" },
    ]);
    mocks.restorePreview.mockResolvedValueOnce(
      restorePreviewResponse({
        itemId: 31,
        beforeName: "conflict.txt",
        afterName: "conflict.txt",
        conflictType: "name_conflict",
        resolution: "trash_existing",
      }),
    );
    mocks.restorePreview.mockResolvedValueOnce(
      restorePreviewResponse({
        itemId: 31,
        beforeName: "conflict.txt",
        afterName: "conflict (1).txt",
        conflictType: "name_conflict",
        resolution: "rename",
      }),
    );
    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("conflictを選択"));
    fireEvent.click(screen.getByRole("button", { name: "復元" }));
    const select = await screen.findByLabelText("解決方法");
    fireEvent.change(select, { target: { value: "rename" } });

    expect(await screen.findByText("conflict (1).txt")).toBeInTheDocument();
  });

  it("shows destructive warning when purge existing is selected", async () => {
    mocks.fetchTrash.mockResolvedValue([
      { id: 32, parent_id: 42, name: "conflict", item_type: "file", extension: "txt" },
    ]);
    mocks.restorePreview.mockResolvedValueOnce(
      restorePreviewResponse({
        itemId: 32,
        beforeName: "conflict.txt",
        afterName: "conflict.txt",
        conflictType: "name_conflict",
        resolution: "trash_existing",
      }),
    );
    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("conflictを選択"));
    fireEvent.click(screen.getByRole("button", { name: "復元" }));

    await waitFor(() => {
      expect(
        screen.getAllByText((_, node) =>
          Boolean(
            node?.textContent?.includes("existing.txt") &&
            node.textContent.includes("ゴミ箱へ移動します"),
          ),
        ).length,
      ).toBeGreaterThan(0);
    });
    expect(
      screen.getAllByText((_, node) =>
        Boolean(
          node?.textContent?.includes("existing.txt") &&
          node.textContent.includes("既存の項目はゴミ箱へ移動されます"),
        ),
      ).length,
    ).toBeGreaterThan(0);
  });

  it("shows root restore and select destination choices for missing parent", async () => {
    mocks.fetchTrash.mockResolvedValue([
      { id: 33, parent_id: 999, name: "orphan", item_type: "file", extension: "txt" },
    ]);
    mocks.restorePreview.mockResolvedValueOnce(
      restorePreviewResponse({
        itemId: 33,
        beforeName: "orphan.txt",
        afterName: "orphan.txt",
        conflictType: "missing_parent",
        resolution: "restore_to_root",
        beforeParentPath: "削除済み、または存在しません",
        afterParentPath: "/ドライブ",
      }),
    );
    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("orphanを選択"));
    fireEvent.click(screen.getByRole("button", { name: "復元" }));

    expect(await screen.findByText("親フォルダなし")).toBeInTheDocument();
    expect(screen.getAllByText("ドライブのルートに復元").length).toBeGreaterThan(0);
    expect(screen.getByText("別のフォルダを選択")).toBeInTheDocument();
    expect(screen.getByText("/ドライブ")).toBeInTheDocument();
  });

  it("keeps all restore conflicts in one preview modal and supports bulk changes", async () => {
    mocks.fetchTrash.mockResolvedValue([
      { id: 34, parent_id: 42, name: "a", item_type: "file", extension: "txt" },
      { id: 35, parent_id: 42, name: "b", item_type: "file", extension: "txt" },
    ]);
    mocks.bulkRestorePreview.mockResolvedValueOnce(
      restorePreviewResponse({
        items: [
          restorePreviewItem({
            itemId: 34,
            beforeName: "a.txt",
            afterName: "a (1).txt",
          }),
          restorePreviewItem({
            itemId: 35,
            beforeName: "b.txt",
            afterName: "b (1).txt",
          }),
        ],
      }),
    );
    mocks.bulkRestorePreview.mockResolvedValueOnce(
      restorePreviewResponse({
        items: [
          restorePreviewItem({
            itemId: 34,
            beforeName: "a.txt",
            afterName: null,
            resolution: "skip",
          }),
          restorePreviewItem({
            itemId: 35,
            beforeName: "b.txt",
            afterName: null,
            resolution: "skip",
          }),
        ],
      }),
    );
    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("aを選択"));
    fireEvent.click(screen.getByLabelText("bを選択"));
    fireEvent.click(screen.getByRole("button", { name: "復元" }));

    expect(
      await screen.findByRole("heading", { name: "復元内容の確認（2件）" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("a.txt").length).toBeGreaterThan(0);
    expect(screen.getAllByText("b.txt").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);

    fireEvent.click(screen.getByText("すべてスキップ"));
    expect(await screen.findByText("スキップ 2 件")).toBeInTheDocument();
  });

  it("allows changing one item after bulk restore resolution is applied", async () => {
    mocks.fetchTrash.mockResolvedValue([
      { id: 36, parent_id: 42, name: "a", item_type: "file", extension: "txt" },
      { id: 37, parent_id: 42, name: "b", item_type: "file", extension: "txt" },
    ]);
    mocks.bulkRestorePreview
      .mockResolvedValueOnce(
        restorePreviewResponse({
          items: [
            restorePreviewItem({
              itemId: 36,
              beforeName: "a.txt",
              afterName: "a (1).txt",
            }),
            restorePreviewItem({
              itemId: 37,
              beforeName: "b.txt",
              afterName: "b (1).txt",
            }),
          ],
        }),
      )
      .mockResolvedValueOnce(
        restorePreviewResponse({
          items: [
            restorePreviewItem({
              itemId: 36,
              beforeName: "a.txt",
              afterName: "a.txt",
              resolution: "trash_existing",
            }),
            restorePreviewItem({
              itemId: 37,
              beforeName: "b.txt",
              afterName: "b.txt",
              resolution: "trash_existing",
            }),
          ],
        }),
      )
      .mockResolvedValueOnce(
        restorePreviewResponse({
          items: [
            restorePreviewItem({
              itemId: 36,
              beforeName: "a.txt",
              afterName: "a (1).txt",
              resolution: "rename",
            }),
            restorePreviewItem({
              itemId: 37,
              beforeName: "b.txt",
              afterName: "b.txt",
              resolution: "trash_existing",
            }),
          ],
        }),
      );
    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("aを選択"));
    fireEvent.click(screen.getByLabelText("bを選択"));
    fireEvent.click(screen.getByRole("button", { name: "復元" }));
    await screen.findByRole("heading", { name: "復元内容の確認（2件）" });
    fireEvent.click(screen.getByText("すべて現在の同名項目をゴミ箱へ移して復元"));
    const selects = await screen.findAllByLabelText("解決方法");
    fireEvent.change(selects[0], { target: { value: "rename" } });

    expect(await screen.findByText("a (1).txt")).toBeInTheDocument();
    expect(mocks.bulkRestorePreview).toHaveBeenCalledTimes(3);
  });

  it("refreshes preview when restore execution returns restore_state_changed", async () => {
    mocks.fetchTrash.mockResolvedValue([
      { id: 38, parent_id: 42, name: "stale", item_type: "file", extension: "txt" },
    ]);
    mocks.restorePreview.mockResolvedValueOnce(
      restorePreviewResponse({
        itemId: 38,
        beforeName: "stale.txt",
        afterName: "stale (1).txt",
      }),
    );
    mocks.restoreDriveItem.mockRejectedValueOnce(
      new ApiError(
        409,
        "確認後に復元先の状態が変更されました。内容を再確認してください",
        [],
        "restore_state_changed",
        "/api/v1/drive_items/38/restore",
        undefined,
        undefined,
        "request-stale",
        {},
        [],
        undefined,
        [],
        restorePreviewResponse({
          itemId: 38,
          beforeName: "stale.txt",
          afterName: "stale (2).txt",
        }),
      ),
    );
    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("staleを選択"));
    fireEvent.click(screen.getByRole("button", { name: "復元" }));
    await screen.findByText("stale (1).txt");
    fireEvent.click(screen.getByRole("button", { name: "復元実行" }));

    expect(await screen.findByText("stale (2).txt")).toBeInTheDocument();
    expect(
      within(screen.getByRole("dialog", { name: "復元内容の確認" })).getByRole("alert"),
    ).toHaveTextContent("確認後に復元先の状態が変更されました");
  });

  it("prevents duplicate submissions while an upload is in progress", async () => {
    let resolveUpload: (() => void) | undefined;
    mocks.uploadFile.mockReturnValue(
      new Promise((resolve) => {
        resolveUpload = () =>
          resolve({
            id: 1,
            parent_id: 42,
            name: "report",
            item_type: "file",
          });
      }),
    );
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    const target = driveDropTarget(container);
    const file = new File(["content"], "report.pdf", { type: "application/pdf" });
    fireEvent.drop(target, { dataTransfer: dataTransferWithFiles([file]) });
    fireEvent.drop(target, { dataTransfer: dataTransferWithFiles([file]) });

    await waitFor(() => {
      expect(mocks.uploadFile).toHaveBeenCalledTimes(1);
    });

    resolveUpload?.();
  });

  it("shows upload progress while a file is uploading", async () => {
    let resolveUpload: (() => void) | undefined;
    mocks.uploadFile.mockImplementation(
      (input) =>
        new Promise((resolve) => {
          input.onProgress?.({ loaded: 5, total: 10, percent: 50 });
          resolveUpload = () =>
            resolve({
              id: 1,
              parent_id: 42,
              name: "movie",
              item_type: "file",
            });
        }),
    );
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    fireEvent.change(fileInput(container), {
      target: { files: [new File(["1234567890"], "movie.mp4", { type: "video/mp4" })] },
    });

    expect(await screen.findByText("アップロード状況")).toBeInTheDocument();
    expect(await screen.findByText(/50%/)).toBeInTheDocument();
    resolveUpload?.();
  });

  it("uploads a selected folder with its relative path hierarchy", async () => {
    const { container } = renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");
    const file = new File(["content"], "clip001.mp4", { type: "video/mp4" });
    Object.defineProperty(file, "webkitRelativePath", {
      value: "素材/camera-a/clip001.mp4",
    });

    fireEvent.change(directoryInput(container), { target: { files: [file] } });

    await waitFor(() => {
      expect(mocks.createDirectory).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: null,
          name: "素材",
          parentId: 42,
        }),
      );
      expect(mocks.createDirectory).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: null,
          name: "camera-a",
          parentId: 100,
        }),
      );
      expect(mocks.createDirectory.mock.calls[0]?.[0].uploadSessionId).toBe(
        mocks.createDirectory.mock.calls[1]?.[0].uploadSessionId,
      );
      expect(mocks.uploadFile.mock.calls[0]?.[0]).toMatchObject({
        file,
        name: "clip001",
        parentId: 101,
      });
    });
  });

  it("groups all primary mobile drive actions in one compact toolbar", async () => {
    const { container } = renderDrivePage("/drive");

    await screen.findByRole("heading", { name: "ドライブ" });
    const toolbar = container.querySelector(".drive-toolbar");
    expect(toolbar).toBeInTheDocument();
    const createButton = screen.getByRole("button", {
      name: "新規作成メニューを開く",
    });
    expect(toolbar).toContainElement(createButton);
    expect(toolbar).toContainElement(screen.getByRole("button", { name: "更新" }));

    fireEvent.click(createButton);
    const menu = screen.getByRole("menu");
    expect(
      within(menu).getByRole("menuitem", { name: "新しいフォルダ" }),
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", { name: "ファイルをアップロード" }),
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole("menuitem", { name: "フォルダーをアップロード" }),
    ).toBeInTheDocument();
  });

  it("keeps the folder form open without copy controls when the name already exists", async () => {
    mocks.createDirectory.mockRejectedValueOnce(
      new ApiError(
        409,
        "同じ名前のフォルダが存在します。",
        [],
        "duplicate_name",
        "/api/v1/drive_items",
        "name",
        "素材",
        "request-folder-409",
      ),
    );
    renderDrivePage("/drive/folder/42");
    await screen.findByText("Reports");

    fireEvent.click(screen.getByRole("button", { name: "新規作成メニューを開く" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "新しいフォルダ" }));
    fireEvent.change(screen.getAllByLabelText("名前")[0], {
      target: { value: "素材" },
    });
    fireEvent.click(screen.getByText("作成"));

    expect(
      await screen.findByText("同じ名前のフォルダが存在します。"),
    ).toBeInTheDocument();
    expect(screen.getAllByDisplayValue("素材").length).toBeGreaterThan(0);
    expect(screen.queryByText("エラー内容をコピー")).not.toBeInTheDocument();

    mocks.createDirectory.mockResolvedValueOnce({
      id: 200,
      parent_id: 42,
      name: "素材2",
      item_type: "directory",
    });
    fireEvent.change(screen.getAllByLabelText("名前")[0], {
      target: { value: "素材2" },
    });
    fireEvent.click(screen.getByText("作成"));

    await waitFor(() => {
      expect(mocks.createDirectory.mock.calls.at(-1)?.[0]).toEqual({
        organizationId: null,
        name: "素材2",
        parentId: 42,
      });
    });
  });

  it("shows search results from organization scope", async () => {
    mocks.searchDriveItems.mockResolvedValue({
      data: [
        {
          id: 9,
          parent_id: null,
          parent_name: "素材",
          name: "meeting",
          item_type: "file",
          extension: "mp4",
          content_type: "video/mp4",
          owner_display_name: "佐藤",
        },
      ],
      meta: { current_page: 1, per_page: 50, total_pages: 1, total_count: 1 },
    });

    renderDrivePage("/drive?q=meeting&scope=organization");

    expect(await screen.findByText("meeting.mp4")).toBeInTheDocument();
    expect(screen.getByText("佐藤")).toBeInTheDocument();
    expect(mocks.searchDriveItems).toHaveBeenCalledWith(
      expect.objectContaining({ query: "meeting", scope: "organization" }),
    );
  });

  it("keeps organization scope when selected before entering a search keyword", async () => {
    renderDrivePage("/drive");

    const scopeSelect = screen.getByLabelText("検索範囲");
    fireEvent.change(scopeSelect, { target: { value: "organization" } });

    await waitFor(() => expect(scopeSelect).toHaveValue("organization"));
    await new Promise((resolve) => window.setTimeout(resolve, 400));
    expect(scopeSelect).toHaveValue("organization");

    fireEvent.change(screen.getByPlaceholderText("ファイル名、拡張子、作成者名"), {
      target: { value: "meeting" },
    });

    await waitFor(() => {
      expect(mocks.searchDriveItems).toHaveBeenCalledWith(
        expect.objectContaining({ query: "meeting", scope: "organization" }),
      );
    });
  });

  it("shows all breadcrumbs and navigates from an intermediate breadcrumb", async () => {
    mocks.fetchDriveItem.mockResolvedValueOnce({
      id: 40,
      parent_id: 30,
      name: "world",
      item_type: "directory",
      breadcrumbs: [
        { id: null, name: "ドライブ" },
        { id: 10, name: "h1" },
        { id: 20, name: "h2" },
        { id: 30, name: "h3" },
        { id: 40, name: "world" },
      ],
    });

    renderDrivePage("/drive/folder/40");

    expect(await screen.findByText("h1")).toBeInTheDocument();
    expect(screen.getByText("h2")).toBeInTheDocument();
    expect(screen.getByText("h3")).toBeInTheDocument();
    expect(
      screen.getByText("world", { selector: "[aria-current='page']" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByText("h2"));

    await waitFor(() => {
      expect(mocks.fetchDriveItem).toHaveBeenCalledWith(null, 20);
    });
  });

  it("moves a file to a folder by drag and drop", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 1,
        parent_id: null,
        name: "clip",
        item_type: "file",
        extension: "mp4",
        content_type: "image/png",
      },
      { id: 2, parent_id: null, name: "素材", item_type: "directory" },
    ]);
    const { container } = renderDrivePage("/drive");

    await screen.findByText("clip.mp4");
    const source = driveItemDragAreaByName("clip.mp4");
    const target = screen.getByText("素材").closest("tr");
    if (!(source instanceof HTMLElement) || !(target instanceof HTMLElement)) {
      throw new Error("drag area or target row was not rendered");
    }

    const dataTransfer = driveItemDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    expect(target).toHaveClass("drop-target");
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() => {
      expect(mocks.bulkMove).toHaveBeenCalledWith(null, [1], 2);
    });
    expect(mocks.moveDriveItem).not.toHaveBeenCalled();
    expect(container.querySelector(".dragging-row")).not.toBeInTheDocument();
  });

  it("starts item drag from the central item information area only", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 1,
        parent_id: null,
        name: "clip",
        item_type: "file",
        extension: "mp4",
        owner_display_name: "佐藤",
        updated_at: "2026-07-20T02:00:00.000Z",
        file_size: 2048,
      },
      { id: 2, parent_id: null, name: "素材", item_type: "directory" },
    ]);
    renderDrivePage("/drive");

    await screen.findByText("clip.mp4");
    const dragArea = driveItemDragAreaByName("clip.mp4");
    const dragTargets = [
      screen.getByText("clip.mp4"),
      dragArea.querySelector(".drive-item-owner"),
      dragArea.querySelector(".drive-item-updated"),
      dragArea.querySelector(".drive-item-size"),
      dragArea,
    ];

    for (const target of dragTargets) {
      if (!(target instanceof HTMLElement)) {
        throw new Error("drag target was not rendered");
      }
      const transfer = driveItemDataTransfer();
      fireEvent.dragStart(target, { dataTransfer: transfer });
      expect(transfer.setData).toHaveBeenCalledWith(
        "application/x-mitsubachi-drive-items",
        JSON.stringify({ itemIds: [1] }),
      );
    }

    const checkboxTransfer = driveItemDataTransfer();
    fireEvent.dragStart(screen.getByLabelText("clipを選択"), {
      dataTransfer: checkboxTransfer,
    });
    expect(checkboxTransfer.setData).not.toHaveBeenCalled();

    const menuTransfer = driveItemDataTransfer();
    fireEvent.dragStart(screen.getByRole("button", { name: "clipの操作メニュー" }), {
      dataTransfer: menuTransfer,
    });
    expect(menuTransfer.setData).not.toHaveBeenCalled();

    const downloadTransfer = driveItemDataTransfer();
    fireEvent.dragStart(screen.getByRole("button", { name: "clipをダウンロード" }), {
      dataTransfer: downloadTransfer,
    });
    expect(downloadTransfer.setData).not.toHaveBeenCalled();
  });

  it("opens a file preview from every central information cell and its whitespace", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 1,
        parent_id: null,
        name: "clip",
        item_type: "file",
        extension: "mp4",
        owner_display_name: "佐藤",
        updated_at: "2026-07-20T02:00:00.000Z",
        file_size: 2048,
        content_type: "image/png",
      },
    ]);
    renderDrivePage("/drive");

    await screen.findByText("clip.mp4");
    const area = driveItemDragAreaByName("clip.mp4");
    const targets = [
      screen.getByText("clip.mp4"),
      area.querySelector(".drive-item-owner"),
      area.querySelector(".drive-item-updated"),
      area.querySelector(".drive-item-size"),
      area,
    ];

    for (const target of targets) {
      if (!(target instanceof HTMLElement)) throw new Error("central target missing");
      clickCentralArea("clip.mp4", target);
      expect(await screen.findByRole("heading", { name: "clip" })).toBeInTheDocument();
      fireEvent.click(openDialogCloseButton("clip"));
    }
  });

  it("opens a directory from the central information area", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 9, parent_id: null, name: "素材", item_type: "directory" },
    ]);
    renderDrivePage("/drive");

    await screen.findByText("素材");
    clickCentralArea("素材");

    await waitFor(() => {
      expect(mocks.fetchDriveItem).toHaveBeenCalledWith(null, 9);
    });
  });

  it("opens a directory with the organization from the current URL", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 9,
        organization_id: 7,
        parent_id: null,
        name: "素材",
        item_type: "directory",
      },
    ]);
    renderDrivePage("/organizations/7/drive");

    await screen.findByText("素材");
    clickCentralArea("素材");

    await waitFor(() => {
      expect(mocks.fetchDriveItem).toHaveBeenCalledWith(7, 9);
    });
  });

  it("does not switch organization from a folder detail response", async () => {
    mocks.fetchDriveItem.mockResolvedValue({
      id: 9,
      organization_id: 3,
      parent_id: null,
      name: "素材",
      item_type: "directory",
      breadcrumbs: [
        { id: null, name: "ドライブ" },
        { id: 9, name: "素材" },
      ],
    });

    renderDrivePage("/organizations/7/drive/folder/9");

    await screen.findByRole("heading", { name: "素材" });
    expect(mocks.fetchDriveItem).toHaveBeenCalledWith(7, 9);
    expect(mocks.fetchDriveItems).toHaveBeenCalledWith(7, 9);
  });

  it("does not open preview after a central-area drag is activated", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 1,
        parent_id: null,
        name: "clip",
        item_type: "file",
        extension: "mp4",
        content_type: "image/png",
      },
      { id: 2, parent_id: null, name: "素材", item_type: "directory" },
    ]);
    renderDrivePage("/drive");

    await screen.findByText("clip.mp4");
    const area = driveItemDragAreaByName("clip.mp4");
    fireEvent.pointerDown(area, { clientX: 10, clientY: 10 });
    fireEvent.dragStart(area, { dataTransfer: driveItemDataTransfer() });
    fireEvent.pointerUp(area, { clientX: 30, clientY: 10 });

    expect(screen.queryByRole("heading", { name: "clip" })).not.toBeInTheDocument();
  });

  it("does not open preview from checkbox, download, or action menu controls", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 1,
        parent_id: null,
        name: "clip",
        item_type: "file",
        extension: "mp4",
        content_type: "image/png",
      },
    ]);
    renderDrivePage("/drive");

    await screen.findByText("clip.mp4");
    fireEvent.click(screen.getByLabelText("clipを選択"));
    fireEvent.click(screen.getByRole("button", { name: "clipをダウンロード" }));
    fireEvent.click(screen.getByRole("button", { name: "clipの操作メニュー" }));

    expect(screen.queryByRole("heading", { name: "clip" })).not.toBeInTheDocument();
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("keeps long mobile file content in separate selection main and action areas", async () => {
    const longName =
      "日本語と-english-and-a-very-long-extension-nameを含む共有資料の最終版";
    const displayedName = `${longName}.extraordinarilylongextension`;
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 301,
        parent_id: null,
        name: longName,
        item_type: "file",
        extension: "extraordinarilylongextension",
        owner_display_name: "しおまち",
        updated_at: "2026-07-23T11:51:00.000Z",
        file_size: 314_572_800,
      },
    ]);
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 320 });
    Object.defineProperty(document.documentElement, "clientWidth", {
      configurable: true,
      value: 320,
    });
    const { container } = renderDrivePage("/drive");

    const filename = await screen.findByTitle(displayedName);
    const row = filename.closest(".file-row");
    if (!(row instanceof HTMLTableRowElement)) throw new Error("file row missing");
    const selection = row.querySelector(".file-select-cell");
    const main = row.querySelector(".file-row-main");
    const actions = row.querySelector(".file-actions-cell");

    expect(selection).toContainElement(screen.getByLabelText(`${longName}を選択`));
    expect(main).toContainElement(filename);
    expect(main?.querySelector("svg")).toBeInTheDocument();
    expect(row).toHaveAttribute("data-selected", "false");
    expect(actions).toContainElement(
      screen.getByRole("button", { name: `${longName}をダウンロード` }),
    );
    expect(actions).toContainElement(
      screen.getByRole("button", { name: `${longName}の操作メニュー` }),
    );
    expect(screen.getByTitle(/しおまち.*300(?:\.0)? MB/)).toHaveClass("mobile-meta");

    fireEvent.click(screen.getByLabelText(`${longName}を選択`));
    expect(row).toHaveClass("selected");
    expect(row).toHaveAttribute("data-selected", "true");
    fireEvent.click(screen.getByRole("button", { name: `${longName}をダウンロード` }));
    expect(mocks.downloadDriveItem).toHaveBeenCalledWith(null, 301);
    fireEvent.click(screen.getByRole("button", { name: `${longName}の操作メニュー` }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      document.documentElement.clientWidth,
    );
    expect(container.querySelector(".file-list-viewport")).toBeInTheDocument();
  });

  it("keeps mobile row position height and scroll offset while selection changes", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 401, parent_id: null, name: "first", item_type: "file" },
      { id: 402, parent_id: null, name: "second", item_type: "file" },
    ]);
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    Object.defineProperty(window, "scrollY", { configurable: true, value: 420 });
    renderDrivePage("/drive");

    const firstCheckbox = await screen.findByLabelText("firstを選択");
    const firstRow = firstCheckbox.closest(".file-row");
    if (!(firstRow instanceof HTMLTableRowElement)) throw new Error("row missing");
    vi.spyOn(firstRow, "getBoundingClientRect").mockReturnValue(
      domRect({ top: 180, left: 0, right: 320, bottom: 256, width: 320, height: 76 }),
    );
    Object.defineProperty(firstRow, "offsetHeight", {
      configurable: true,
      value: 76,
    });
    const beforeRect = firstRow.getBoundingClientRect();
    const beforeScrollY = window.scrollY;
    const beforeHeight = firstRow.offsetHeight;

    fireEvent.click(firstCheckbox);
    expect(
      await screen.findByRole("region", { name: "選択中の項目を操作" }),
    ).toHaveClass("mobile-selection-bar");
    fireEvent.click(screen.getByLabelText("secondを選択"));
    expect(screen.getByText("2件選択中")).toBeInTheDocument();

    expect(firstCheckbox.closest(".file-row")).toBe(firstRow);
    expect(firstRow.getBoundingClientRect().top).toBe(beforeRect.top);
    expect(firstRow.offsetHeight).toBe(beforeHeight);
    expect(window.scrollY).toBe(beforeScrollY);

    fireEvent.click(screen.getByRole("button", { name: "選択解除" }));
    expect(
      screen.queryByRole("region", { name: "選択中の項目を操作" }),
    ).not.toBeInTheDocument();
    expect(firstCheckbox.closest(".file-row")).toBe(firstRow);
    expect(firstRow.getBoundingClientRect().top).toBe(beforeRect.top);
    expect(firstRow.offsetHeight).toBe(beforeHeight);
    expect(window.scrollY).toBe(beforeScrollY);
  });

  it("opens a file with Enter and Space from the central information area", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 1,
        parent_id: null,
        name: "clip",
        item_type: "file",
        extension: "mp4",
        content_type: "image/png",
      },
    ]);
    renderDrivePage("/drive");

    const area = await screen.findByRole("button", { name: "clip.mp4を開く" });
    fireEvent.keyDown(area, { key: "Enter" });
    expect(await screen.findByRole("heading", { name: "clip" })).toBeInTheDocument();
    fireEvent.click(openDialogCloseButton("clip"));

    fireEvent.keyDown(area, { key: " " });
    expect(await screen.findByRole("heading", { name: "clip" })).toBeInTheDocument();
  });

  it("moves a folder to another folder by drag and drop", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "before", item_type: "directory" },
      { id: 2, parent_id: null, name: "after", item_type: "directory" },
    ]);
    renderDrivePage("/drive");

    await screen.findByText("before");
    const source = driveItemDragAreaByName("before");
    const target = screen.getByText("after").closest("tr");
    if (!(source instanceof HTMLElement) || !(target instanceof HTMLElement)) {
      throw new Error("rows were not rendered");
    }

    const dataTransfer = driveItemDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() => {
      expect(mocks.bulkMove).toHaveBeenCalledWith(null, [1], 2);
    });
  });

  it("invalidates source and destination organization drive caches after move", async () => {
    mocks.bulkMove.mockResolvedValueOnce({
      message: "移動しました",
      organization_id: 8,
    });
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 1,
        organization_id: 7,
        parent_id: null,
        name: "before",
        item_type: "directory",
      },
      {
        id: 2,
        organization_id: 8,
        parent_id: null,
        name: "after",
        item_type: "directory",
      },
    ]);
    const { queryClient } = renderDrivePage("/organizations/7/drive");
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    await screen.findByText("before");
    const source = driveItemDragAreaByName("before");
    const target = screen.getByText("after").closest("tr");
    if (!(source instanceof HTMLElement) || !(target instanceof HTMLElement)) {
      throw new Error("rows were not rendered");
    }

    const dataTransfer = driveItemDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() => {
      expect(mocks.bulkMove).toHaveBeenCalledWith(7, [1], 2);
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["drive-items", 7] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["drive-items", 8] });
  });

  it("moves selected files together by drag and drop", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "a", item_type: "file", extension: "txt" },
      { id: 2, parent_id: null, name: "b", item_type: "file", extension: "txt" },
      { id: 3, parent_id: null, name: "folder", item_type: "directory" },
    ]);
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByLabelText("aを選択"));
    fireEvent.click(screen.getByLabelText("bを選択"));
    const source = driveItemDragAreaByName("a.txt");
    const target = screen.getByText("folder").closest("tr");
    if (!(source instanceof HTMLElement) || !(target instanceof HTMLElement)) {
      throw new Error("rows were not rendered");
    }

    const dataTransfer = driveItemDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() => {
      expect(mocks.bulkMove).toHaveBeenCalledWith(null, [1, 2], 3);
    });
  });

  it.each(["selection", "row menu", "context menu"])(
    "organizes existing audio from the %s without uploading it",
    async (entry) => {
      mocks.fetchDriveItems.mockResolvedValue([
        { id: 41, parent_id: 42, name: "放送", item_type: "file", extension: "mp3" },
        { id: 42, parent_id: 42, name: "案内", item_type: "file", extension: "wav" },
      ]);
      const job = {
        id: 55,
        source_id: 41,
        source_name: "放送",
        state: "queued",
        error_code: null,
        output_folder_id: null,
        processing_options: { transcription: "none", gemini: false },
      };
      mocks.fetchAudioJobs.mockResolvedValue([]);
      mocks.queueAudioJobs.mockImplementation(() => {
        mocks.fetchAudioJobs.mockResolvedValue([job]);
        return Promise.resolve([job]);
      });
      localStorage.setItem(
        "drive-audio-settings:13:undefined",
        JSON.stringify({
          scope: "split",
          output: "split",
          mode: null,
          model: null,
          destination: "current",
          folderId: null,
          folderName: "",
          folderMode: "none",
        }),
      );
      const { queryClient } = renderDrivePage("/organizations/13/drive/folder/42");
      queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
        audio_organizing: {
          detection: "silence",
          transcription: "none",
          gemini: false,
        },
      });
      const selection = await screen.findByLabelText("放送を選択");
      if (entry !== "row menu") {
        fireEvent.click(selection);
        fireEvent.click(screen.getByLabelText("案内を選択"));
      }
      if (entry === "row menu")
        fireEvent.click(screen.getByRole("button", { name: "放送の操作メニュー" }));
      if (entry === "context menu") fireEvent.contextMenu(selection.closest("tr")!);
      fireEvent.click(
        await screen.findByRole(entry === "selection" ? "button" : "menuitem", {
          name: "AIで素材を整理",
        }),
      );

      const ids = entry === "row menu" ? [41] : [41, 42];
      await waitFor(() =>
        expect(mocks.queueAudioJobs).toHaveBeenCalledWith(
          13,
          ids,
          42,
          expect.any(String),
          undefined,
          true,
          {
            scope: "split",
            mode: null,
            model: null,
            routing: false,
            folder_mode: "original",
          },
          undefined,
          false,
          expect.any(AbortSignal),
        ),
      );
      expect(
        await screen.findByRole("region", { name: "AI素材整理の進捗" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(mocks.bulkMove).not.toHaveBeenCalled();
      expect(mocks.uploadFile).not.toHaveBeenCalled();
    },
  );

  it("uploads through the normal Drive endpoint before organizing an AI intake file", async () => {
    mocks.fetchAudioJobs.mockResolvedValue([]);
    mocks.queueAudioJobs.mockResolvedValue([]);
    mocks.uploadFile.mockResolvedValue({
      id: 99,
      name: "新しい音声",
      item_type: "file",
      extension: "wav",
    });
    localStorage.setItem(
      "drive-audio-settings:13:undefined",
      JSON.stringify({
        scope: "split",
        output: "split",
        mode: null,
        model: null,
        destination: "current",
        folderId: null,
        folderName: "",
        folderMode: "none",
      }),
    );
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      enabled: true,
      audio_organizing: { detection: "silence", transcription: "none", gemini: false },
    });
    const input = await screen.findByLabelText("AI素材を選択");
    expect(input).toHaveAttribute("accept", ".mp3,.wav,.flac");
    const toolbar = within(screen.getByRole("group", { name: "ファイル一覧の操作" }));
    const create = toolbar.getByRole("button", { name: "新規作成メニューを開く" });
    const upload = toolbar.getByRole("button", { name: "AI素材アップロード" });
    const refresh = toolbar.getByRole("button", { name: "更新" });
    expect(create.parentElement?.nextElementSibling).toBe(upload.parentElement);
    expect(upload.parentElement?.nextElementSibling).toBe(refresh);
    expect(
      screen.queryByRole("group", { name: "AI素材アップロードの実行内容" }),
    ).not.toBeInTheDocument();
    const settings = toolbar.getByRole("button", { name: "AI素材整理の設定" });
    expect(upload).toHaveClass("button-secondary");
    expect(settings).toHaveClass("button-secondary");
    const selectFiles = vi.spyOn(input, "click").mockImplementation(() => {});
    fireEvent.click(upload);
    expect(selectFiles).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("group", { name: "AI素材整理の設定" }),
    ).not.toBeInTheDocument();
    selectFiles.mockRestore();
    fireEvent.change(input, {
      target: { files: [new File(["wav"], "new.wav", { type: "audio/wav" })] },
    });
    await waitFor(() =>
      expect(mocks.queueAudioJobs).toHaveBeenCalledWith(
        13,
        [99],
        null,
        expect.any(String),
        undefined,
        true,
        {
          scope: "split",
          mode: null,
          model: null,
          routing: false,
          folder_mode: "original",
        },
        undefined,
        false,
        expect.any(AbortSignal),
      ),
    );
    expect(mocks.uploadFile).toHaveBeenCalledWith(
      expect.objectContaining({ organizeAfterUpload: true }),
    );
  });

  it("解析もファイル操作も選ばない場合は通常アップロードだけを行う", async () => {
    localStorage.setItem(
      "drive-audio-settings:13:undefined",
      JSON.stringify({
        scope: "split",
        output: "rename",
        mode: null,
        model: null,
        destination: "current",
        folderId: null,
        folderName: "",
        folderMode: "none",
      }),
    );
    mocks.uploadFile.mockResolvedValue({
      id: 99,
      name: "録音",
      item_type: "file",
      extension: "wav",
    });
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      enabled: true,
      audio_organizing: { detection: "silence", transcription: "cloud", gemini: true },
    });
    fireEvent.change(await screen.findByLabelText("AI素材を選択"), {
      target: { files: [new File(["wav"], "録音.wav", { type: "audio/wav" })] },
    });
    await waitFor(() =>
      expect(mocks.uploadFile).toHaveBeenCalledWith(
        expect.objectContaining({ organizeAfterUpload: false }),
      ),
    );
    expect(mocks.queueAudioJobs).not.toHaveBeenCalled();
  });

  it("opens the toolbar settings under the full AI upload button and applies a destination", async () => {
    const settingsKey = "drive-audio-settings:13:undefined";
    const previous = localStorage.getItem(settingsKey);
    const folder = { id: 55, parent_id: null, name: "整理先", item_type: "directory" };
    mocks.fetchDriveItems.mockImplementation((_organizationId, parentId) =>
      Promise.resolve(parentId === null ? [folder] : []),
    );
    mocks.fetchDriveItem.mockResolvedValue(folder);
    mocks.fetchAudioJobs.mockResolvedValue([]);
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      enabled: true,
      audio_organizing: {
        detection: "silence",
        transcription: "browser",
        gemini: true,
      },
    });
    const chevron = await screen.findByRole("button", { name: "AI素材整理の設定" });
    const buttonRect = vi
      .spyOn(chevron.parentElement!, "getBoundingClientRect")
      .mockReturnValue(
        domRect({
          top: 80,
          left: 175,
          right: 365,
          bottom: 120,
          width: 190,
          height: 40,
        }),
      );
    try {
      fireEvent.click(chevron);
      const menu = screen.getByRole("group", { name: "AI素材整理の設定" });
      expect(menu).toHaveStyle({ left: "175px", top: "126px" });
      expect(chevron).toHaveAttribute("aria-expanded", "true");
      expect(
        screen.queryByRole("group", { name: "AI素材アップロードの実行内容" }),
      ).not.toBeInTheDocument();
      const box = (name: string) => within(menu).getByRole("checkbox", { name });
      const original = within(menu).getByRole("radio", {
        name: "元ファイルのまま保存する",
      });
      const split = within(menu).getByRole("radio", {
        name: "個別の素材ファイルに分割する",
      });
      expect(original).toBeChecked();
      expect(
        within(menu).queryByRole("checkbox", { name: "新規フォルダにまとめる" }),
      ).not.toBeInTheDocument();
      expect(box("素材の内容を解析する")).toBeChecked();
      expect(box("内容に合わせて名前を変更する")).toBeChecked();
      fireEvent.click(split);
      expect(within(menu).getAllByRole("checkbox")).toHaveLength(2);
      expect(split).toHaveAccessibleDescription("素材ごとに音声を作成します。");
      expect(
        within(menu).queryByText(
          "分割した素材は、元ファイルごとにフォルダにまとめます。",
          { exact: true },
        ),
      ).not.toBeInTheDocument();
      expect(box("内容に合わせて名前を変更する")).toBeChecked();
      fireEvent.click(box("素材の内容を解析する"));
      expect(box("内容に合わせて名前を変更する")).toBeEnabled();
      fireEvent.click(box("内容に合わせて名前を変更する"));
      expect(box("素材の内容を解析する")).toBeChecked();
      expect(within(menu).getByRole("status")).toHaveTextContent(
        "名前の変更に必要な素材解析を有効にしました。",
      );
      expect(localStorage.getItem(settingsKey)).toContain('"folderMode":"ai"');
      fireEvent.click(original);
      expect(
        within(menu).queryByRole("checkbox", { name: "新規フォルダにまとめる" }),
      ).not.toBeInTheDocument();
      expect(box("内容に合わせて名前を変更する")).toBeChecked();
      expect(localStorage.getItem(settingsKey)).toContain('"folderMode":"none"');
      fireEvent.click(split);
      expect(split).toHaveAccessibleDescription("素材ごとに音声を作成します。");
      expect(
        within(menu).queryByText(
          "分割した素材は、元ファイルごとにフォルダにまとめます。",
          { exact: true },
        ),
      ).not.toBeInTheDocument();
      expect(box("内容に合わせて名前を変更する")).toBeChecked();
      fireEvent.click(box("素材の内容を解析する"));
      expect(box("内容に合わせて名前を変更する")).not.toBeChecked();
      expect(within(menu).getByRole("status")).toHaveTextContent(
        "素材解析を無効にしたため、名前の変更も無効にしました。",
      );
      fireEvent.click(box("素材の内容を解析する"));
      expect(
        within(menu).queryByText("詳細設定", { exact: true }),
      ).not.toBeInTheDocument();
      expect(within(menu).queryByRole("combobox")).not.toBeInTheDocument();
      expect(localStorage.getItem(settingsKey)).toContain('"folderMode":"original"');
      expect(localStorage.getItem(settingsKey)).toContain('"model":"auto"');
      expect(mocks.uploadFile).not.toHaveBeenCalled();

      fireEvent.keyDown(menu, { key: "Escape" });
      expect(chevron).toHaveFocus();
      expect(
        screen.queryByRole("group", { name: "AI素材整理の設定" }),
      ).not.toBeInTheDocument();
    } finally {
      buttonRect.mockRestore();
      if (previous === null) localStorage.removeItem(settingsKey);
      else localStorage.setItem(settingsKey, previous);
    }
  });

  it("shows AI toolbar controls only when the tenant permits AI uploads", async () => {
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    const key = ["organization-audio-preferences", undefined, 13];
    const options = { detection: "silence", transcription: "cloud", gemini: false };
    queryClient.setQueryData(key, {
      enabled: true,
      audio_organizing: options,
    });
    fireEvent.click(await screen.findByRole("button", { name: "AI素材整理の設定" }));
    const menu = screen.getByRole("group", { name: "AI素材整理の設定" });
    expect(
      within(menu).queryByText("詳細設定", { exact: true }),
    ).not.toBeInTheDocument();
    expect(
      within(menu).getByRole("checkbox", {
        name: "内容に合わせて名前を変更する",
      }),
    ).toBeDisabled();
    expect(
      within(menu).getByText("名前の変更は組織の設定で利用できません。"),
    ).toBeVisible();
    expect(within(menu).queryByLabelText("文字起こしモデル")).not.toBeInTheDocument();
    await act(() =>
      queryClient.setQueryData(key, {
        enabled: false,
        audio_organizing: null,
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "AI素材アップロード" }),
      ).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole("group", { name: "AI素材整理の設定" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "更新" })).toBeVisible();
  });

  it("keeps running work visible but offers no way to start when the Drive entry is closed", async () => {
    const job = {
      id: 71,
      source_id: 41,
      source_name: "放送",
      state: "running",
      error_code: null,
      output_folder_id: null,
      processing_options: { transcription: "none", gemini: false },
    };
    mocks.fetchAudioJobs.mockResolvedValue([job]);
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      enabled: true,
      audio_organizing: { detection: "silence", transcription: "none", gemini: false },
      processing_modes: { drive: false, batch: true },
    });
    expect(
      await screen.findByRole("region", { name: "AI素材整理の進捗" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "AI素材アップロード" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "AI素材整理の設定" }),
    ).not.toBeInTheDocument();
  });

  it("uses the same saved AI run settings for every audio file in the upload", async () => {
    const key = "drive-audio-settings:13:undefined";
    localStorage.setItem(
      key,
      JSON.stringify({
        scope: "transcription",
        mode: "standard",
        model: "small",
        destination: "folder",
        folderId: 55,
        folderName: "保存先",
        folderMode: "original",
      }),
    );
    try {
      mocks.uploadFile.mockImplementation(({ file }) =>
        Promise.resolve({
          id: file.name === "first.wav" ? 91 : 92,
          name: file.name,
          item_type: "file",
          extension: "wav",
        }),
      );
      mocks.queueAudioJobs.mockResolvedValue([]);
      mocks.fetchAudioJobs.mockResolvedValue([]);
      const { queryClient } = renderDrivePage("/organizations/13/drive");
      queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
        enabled: true,
        audio_organizing: {
          detection: "silence",
          transcription: "browser",
          gemini: true,
        },
      });
      const input = await screen.findByLabelText("AI素材を選択");
      expect(input).toHaveAttribute("multiple");
      fireEvent.change(input, {
        target: {
          files: [
            new File(["wav"], "first.wav", { type: "audio/wav" }),
            new File(["wav"], "second.wav", { type: "audio/wav" }),
          ],
        },
      });
      await waitFor(() => expect(mocks.queueAudioJobs).toHaveBeenCalledTimes(2));
      for (const id of [91, 92]) {
        expect(mocks.queueAudioJobs).toHaveBeenCalledWith(
          13,
          [id],
          null,
          expect.any(String),
          undefined,
          true,
          {
            scope: "full",
            mode: "standard",
            model: "small",
            routing: false,
            folder_mode: "original",
            keep_names: true,
          },
          expect.any(String),
          false,
          expect.any(AbortSignal),
        );
      }
    } finally {
      localStorage.removeItem(key);
    }
  });

  it.each([
    {
      output: "rename",
      grouping: true,
      rename: true,
      folderMode: "none",
      namingOnly: true,
    },
    {
      output: "split",
      grouping: true,
      rename: true,
      folderMode: "ai",
      namingOnly: false,
    },
    {
      output: "split",
      grouping: false,
      rename: true,
      folderMode: "ai",
      namingOnly: false,
    },
    {
      output: "split",
      grouping: true,
      rename: false,
      folderMode: "original",
      namingOnly: false,
    },
  ] as const)(
    "設定をAPIに変換する $output / $grouping / $rename",
    async ({ output, grouping, rename, folderMode, namingOnly }) => {
      localStorage.setItem(
        "drive-audio-settings:13:undefined",
        JSON.stringify({
          scope: "full",
          output,
          rename,
          groupSplitFiles: grouping,
          folderMode: "ai",
          mode: "server",
          model: "auto",
          destination: "current",
          folderId: null,
          folderName: "",
        }),
      );
      mocks.uploadFile.mockResolvedValue({
        id: 99,
        name: "録音",
        item_type: "file",
        extension: "wav",
      });
      mocks.queueAudioJobs.mockResolvedValue([]);
      mocks.fetchAudioJobs.mockResolvedValue([]);
      const { queryClient } = renderDrivePage("/organizations/13/drive");
      queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
        enabled: true,
        audio_organizing: {
          detection: "silence",
          transcription: "cloud",
          gemini: true,
        },
      });
      fireEvent.change(await screen.findByLabelText("AI素材を選択"), {
        target: { files: [new File(["wav"], "録音.wav", { type: "audio/wav" })] },
      });
      await waitFor(() => expect(mocks.queueAudioJobs).toHaveBeenCalledTimes(1));
      expect(mocks.queueAudioJobs.mock.calls[0]?.[6]).toEqual({
        scope: "full",
        mode: "server",
        model: "auto",
        routing: false,
        folder_mode: folderMode,
        ...(namingOnly ? { naming_only: true } : {}),
        ...(rename ? {} : { keep_names: true }),
      });
    },
  );

  it("命名のみは保存先を送らず、元ファイルの命名だけを依頼する", async () => {
    const key = "drive-audio-settings:13:undefined";
    localStorage.setItem(
      key,
      JSON.stringify({
        scope: "full",
        output: "rename",
        mode: "server",
        model: "auto",
        destination: "folder",
        folderId: 55,
        folderName: "保存先",
      }),
    );
    try {
      mocks.uploadFile.mockResolvedValue({
        id: 91,
        name: "first.wav",
        item_type: "file",
        extension: "wav",
      });
      mocks.queueAudioJobs.mockResolvedValue([]);
      mocks.fetchAudioJobs.mockResolvedValue([]);
      const { queryClient } = renderDrivePage("/organizations/13/drive");
      queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
        enabled: true,
        audio_organizing: {
          detection: "silence",
          transcription: "cloud",
          gemini: true,
        },
      });
      fireEvent.change(await screen.findByLabelText("AI素材を選択"), {
        target: { files: [new File(["wav"], "first.wav", { type: "audio/wav" })] },
      });
      await waitFor(() => expect(mocks.queueAudioJobs).toHaveBeenCalledTimes(1));
      expect(mocks.queueAudioJobs).toHaveBeenCalledWith(
        13,
        [91],
        null,
        expect.any(String),
        undefined,
        true,
        {
          scope: "full",
          mode: "server",
          model: "auto",
          routing: false,
          folder_mode: "none",
          naming_only: true,
          keep_names: true,
        },
        undefined,
        false,
        expect.any(AbortSignal),
      );
    } finally {
      localStorage.removeItem(key);
    }
  });

  it("未保存設定は元ファイルを分割せず、内容に合わせた改名を依頼する", async () => {
    localStorage.removeItem("drive-audio-settings:13:undefined");
    mocks.uploadFile.mockResolvedValue({
      id: 92,
      name: "second.wav",
      item_type: "file",
      extension: "wav",
    });
    mocks.queueAudioJobs.mockResolvedValue([]);
    mocks.fetchAudioJobs.mockResolvedValue([]);
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      enabled: true,
      audio_organizing: { detection: "silence", transcription: "cloud", gemini: true },
    });
    fireEvent.change(await screen.findByLabelText("AI素材を選択"), {
      target: { files: [new File(["wav"], "second.wav", { type: "audio/wav" })] },
    });
    await waitFor(() => expect(mocks.queueAudioJobs).toHaveBeenCalledTimes(1));
    expect(mocks.queueAudioJobs.mock.calls[0]?.[6]).toEqual({
      scope: "full",
      mode: "server",
      model: "auto",
      routing: false,
      folder_mode: "none",
      naming_only: true,
    });
  });

  it("recovers interrupted jobs without restarting them before confirmation", async () => {
    const job = {
      id: 124,
      source_id: 41,
      source_name: "再開対象",
      state: "queued",
      output_folder_id: 55,
      browser_vad_pending: true,
      browser_run_state: "interrupted",
      processing_options: {
        detection: "browser_vad",
        transcription: "none",
        gemini: false,
      },
    };
    mocks.fetchAudioJobs.mockResolvedValue([job]);
    mocks.transitionBrowserRun.mockImplementation((_org, _id, transition: string) => {
      const updated = {
        ...job,
        browser_run_state: transition === "resume" ? "active" : "interrupted",
      };
      mocks.fetchAudioJobs.mockResolvedValue([updated]);
      return Promise.resolve(updated);
    });
    let signal: AbortSignal | undefined;
    mocks.detectBrowserSpeech.mockImplementation(
      (_org, _source, incoming: AbortSignal) => {
        signal = incoming;
        return new Promise((_, reject) =>
          incoming.addEventListener(
            "abort",
            () => reject(new DOMException("Canceled", "AbortError")),
            {
              once: true,
            },
          ),
        );
      },
    );
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      audio_organizing: job.processing_options,
    });
    const panel = await screen.findByRole("region", { name: "AI素材整理の進捗" });
    fireEvent.click(within(panel).getByRole("button", { name: "詳細を表示" }));
    expect(mocks.detectBrowserSpeech).not.toHaveBeenCalled();
    const tryLeaving = () =>
      window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(tryLeaving()).toBe(true);
    fireEvent.click(within(panel).getByRole("button", { name: "処理を再開" }));
    await waitFor(() => expect(signal).toBeDefined());
    expect(tryLeaving()).toBe(false);
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(tryLeaving()).toBe(false);
    expect(panel).toBeVisible();
    expect(signal?.aborted).toBe(false);
    expect(mocks.transitionBrowserRun).toHaveBeenCalledTimes(1);
    fireEvent.click(within(panel).getByRole("button", { name: "詳細を表示" }));
    fireEvent.click(within(panel).getByRole("button", { name: "中断" }));
    const dialog = await screen.findByRole("dialog", { name: "ブラウザ処理を中断" });
    expect(signal?.aborted).toBe(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "この音声を中断" }));
    await waitFor(() => expect(signal?.aborted).toBe(true));
    expect(mocks.transitionBrowserRun).toHaveBeenCalledWith(
      13,
      124,
      "pause",
      expect.any(String),
      undefined,
      expect.any(AbortSignal),
      undefined,
    );
    expect(mocks.completeBrowserVad).not.toHaveBeenCalled();
    expect(await within(panel).findByText("中断中")).toBeVisible();
    expect(tryLeaving()).toBe(true);
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    await act(() =>
      queryClient.refetchQueries({ queryKey: ["audio-organizing", 13, undefined] }),
    );
    expect(panel).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "AI素材整理の進捗を表示" }));
    expect(screen.getByRole("button", { name: "処理を再開" })).toBeVisible();
  });

  it.each([true, false])(
    "resumes only unfinished segments after failure (pause acknowledged: %s)",
    async (pauseAcknowledged) => {
      const job = {
        id: 125,
        source_id: 45,
        source_name: "再開する音声",
        state: "completed",
        generated_count: 2,
        transcribed_count: 1,
        analysis_running: true,
        browser_run_state: "active",
        processing_options: { transcription: "browser", gemini: true },
      };
      const saved = { transcription_state: "succeeded", summary_state: "queued" };
      const segments = [
        { id: 1, drive_item_id: 51, start_ms: 0, end_ms: 1000, analysis: saved },
        { id: 2, drive_item_id: 52, start_ms: 1000, end_ms: 2000, analysis: null },
      ];
      mocks.fetchAudioJobs.mockResolvedValue([job]);
      mocks.fetchDriveAudioAnalyses.mockResolvedValue({
        data: segments,
        available: { browser_transcription: true },
      });
      mocks.transitionBrowserRun.mockImplementation((_org, _id, action: string) => {
        if (action === "pause" && !pauseAcknowledged)
          return Promise.reject(new Error("通信が切断されました。"));
        const updated = {
          ...job,
          browser_run_state: action === "pause" ? "interrupted" : "active",
        };
        mocks.fetchAudioJobs.mockResolvedValue([updated]);
        return Promise.resolve(updated);
      });
      const result = { transcription: "再開後の文字起こし" };
      const savedAfterResume = { ...saved, ...result };
      let rejectInference: ((error: Error) => void) | undefined;
      mocks.transcribeInBrowser
        .mockImplementationOnce(
          () =>
            new Promise((_, reject) => {
              rejectInference = reject;
            }),
        )
        .mockResolvedValueOnce(result);
      mocks.requestDriveAudioAnalysis.mockImplementationOnce(() => {
        mocks.fetchAudioJobs.mockResolvedValue([
          {
            ...job,
            transcribed_count: 2,
            analysis_running: false,
            browser_run_state: null,
          },
        ]);
        mocks.fetchDriveAudioAnalyses.mockResolvedValue({
          data: [segments[0], { ...segments[1], analysis: savedAfterResume }],
          available: { browser_transcription: true },
        });
        return Promise.resolve(savedAfterResume);
      });

      const { queryClient } = renderDrivePage("/organizations/13/drive");
      queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
        audio_organizing: { ...job.processing_options, detection: "silence" },
      });
      const panel = await screen.findByRole("region", { name: "AI素材整理の進捗" });
      fireEvent.click(within(panel).getByRole("button", { name: "詳細を表示" }));
      expect(
        await within(panel).findByText("ブラウザ処理の状態を確認中"),
      ).toBeVisible();
      expect(mocks.transcribeInBrowser).not.toHaveBeenCalled();
      expect(
        within(panel).queryByRole("button", { name: "中断" }),
      ).not.toBeInTheDocument();
      mocks.fetchAudioJobs.mockResolvedValue([
        { ...job, browser_run_state: "interrupted" },
      ]);
      await act(() =>
        queryClient.refetchQueries({ queryKey: ["audio-organizing", 13, undefined] }),
      );
      const resume = await within(panel).findByRole("button", { name: "処理を再開" });
      expect(mocks.transcribeInBrowser).not.toHaveBeenCalled();
      fireEvent.click(resume);

      expect(await within(panel).findByRole("button", { name: "中断" })).toBeVisible();
      await waitFor(() => expect(rejectInference).toBeDefined());
      act(() => rejectInference?.(new Error("端末の推論に失敗しました。")));
      expect(
        await within(panel).findByText(/端末の推論に失敗しました。/),
      ).toBeVisible();
      if (!pauseAcknowledged) {
        expect(
          await within(panel).findByText(/中断状態をサーバーで確認しています。/),
        ).toBeVisible();
        expect(
          within(panel).queryByRole("button", { name: "処理を再開" }),
        ).not.toBeInTheDocument();
        mocks.fetchAudioJobs.mockResolvedValue([
          { ...job, browser_run_state: "interrupted" },
        ]);
        await act(() =>
          queryClient.refetchQueries({ queryKey: ["audio-organizing", 13, undefined] }),
        );
      }
      const resumeAfterFailure = await within(panel).findByRole("button", {
        name: "処理を再開",
      });
      const lease: unknown = mocks.transitionBrowserRun.mock.calls[0]?.[3];
      expect(mocks.transitionBrowserRun).toHaveBeenCalledWith(
        13,
        125,
        "pause",
        lease,
        undefined,
        expect.any(AbortSignal),
        {
          stage: "inference",
          code: "inference_error",
          attempt: undefined,
          segment_id: 2,
        },
      );
      expect(mocks.transcribeInBrowser).toHaveBeenCalledTimes(1);
      fireEvent.click(resumeAfterFailure);
      await waitFor(() =>
        expect(mocks.requestDriveAudioAnalysis).toHaveBeenCalledWith(
          13,
          125,
          expect.objectContaining({ segment_id: 2, ...result }),
          expect.any(AbortSignal),
        ),
      );
      expect(
        mocks.transcribeInBrowser.mock.calls.map((call: unknown[]) => call[1]),
      ).toEqual([52, 52]);
      expect(mocks.queueAudioJobs).not.toHaveBeenCalled();
      expect(mocks.detectBrowserSpeech).not.toHaveBeenCalled();
    },
  );

  it("waits for the prepared source folder before starting browser speech detection", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 41, name: "新しい音声", item_type: "file", extension: "mp3" },
    ]);
    mocks.fetchAudioJobs.mockResolvedValue([]);
    const job = {
      id: 99,
      source_id: 41,
      source_name: "000-新しい音声",
      state: "queued",
      output_folder_id: 55,
      browser_vad_pending: true,
      browser_run_state: "active",
      processing_options: {
        detection: "browser_vad",
        transcription: "none",
        gemini: false,
      },
    };
    let finishRegistration: (() => void) | undefined;
    mocks.queueAudioJobs.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRegistration = () => {
            mocks.fetchAudioJobs.mockResolvedValue([job]);
            resolve([job]);
          };
        }),
    );
    const result = { segments: [[0, 1000]] };
    mocks.detectBrowserSpeech.mockResolvedValue({
      result,
      waveform: { durationMs: 1000, bucketMs: 10, peaks: Float32Array.of(2 / 255) },
    });
    mocks.completeBrowserVad.mockImplementationOnce(() => {
      const updated = { ...job, browser_vad_pending: false };
      mocks.fetchAudioJobs.mockResolvedValue([updated]);
      return Promise.resolve(updated);
    });
    localStorage.setItem(
      "drive-audio-settings:13:undefined",
      JSON.stringify({
        scope: "split",
        output: "split",
        mode: null,
        model: null,
        destination: "current",
        folderId: null,
        folderName: "",
        folderMode: "none",
      }),
    );
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      audio_organizing: {
        detection: "browser_vad",
        transcription: "none",
        gemini: false,
      },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "新しい音声の操作メニュー" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "AIで素材を整理" }));

    await waitFor(() =>
      expect(mocks.queueAudioJobs).toHaveBeenCalledExactlyOnceWith(
        13,
        [41],
        null,
        expect.any(String),
        undefined,
        true,
        {
          scope: "split",
          mode: null,
          model: null,
          routing: false,
          folder_mode: "original",
        },
        expect.any(String),
        false,
        expect.any(AbortSignal),
      ),
    );
    expect(mocks.detectBrowserSpeech).not.toHaveBeenCalled();
    finishRegistration?.();
    await waitFor(() =>
      expect(mocks.completeBrowserVad).toHaveBeenCalledExactlyOnceWith(
        13,
        99,
        result,
        expect.any(String),
        expect.any(AbortSignal),
      ),
    );
    expect(mocks.detectBrowserSpeech).toHaveBeenCalledExactlyOnceWith(
      13,
      { itemId: 41 },
      expect.any(AbortSignal),
      expect.any(Function),
      expect.objectContaining({ max_source_bytes: expect.any(Number) as unknown }),
    );
    expect(screen.getByRole("link", { name: "保存先フォルダを開く" })).toHaveAttribute(
      "href",
      "/organizations/13/drive/folder/55",
    );
  });

  it("dismisses inactive audio progress and keeps work in progress visible", async () => {
    let finishSecondUpload: (() => void) | undefined;
    mocks.uploadFile
      .mockResolvedValueOnce({ id: 91, name: "先の音声" })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishSecondUpload = () => resolve({ id: 92, name: "後の音声" });
          }),
      );
    const makeJob = (id: number) => ({
      id,
      source_id: id,
      source_name: id === 91 ? "先の音声" : "後の音声",
      state: "running",
      processing_options: { transcription: "none", gemini: false },
    });
    mocks.fetchAudioJobs.mockResolvedValue([]);
    mocks.queueAudioJobs
      .mockImplementationOnce(() => {
        mocks.fetchAudioJobs.mockResolvedValue([makeJob(91)]);
        return Promise.resolve([makeJob(91)]);
      })
      .mockImplementationOnce(() => {
        mocks.fetchAudioJobs.mockResolvedValue([
          makeJob(92),
          { ...makeJob(91), state: "completed" },
        ]);
        return Promise.resolve([makeJob(92)]);
      });
    localStorage.setItem(
      "drive-audio-settings:13:undefined",
      JSON.stringify({
        scope: "split",
        output: "split",
        mode: null,
        model: null,
        destination: "current",
        folderId: null,
        folderName: "",
        folderMode: "none",
      }),
    );
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      enabled: true,
      audio_organizing: { detection: "silence", transcription: "none", gemini: false },
    });
    fireEvent.change(await screen.findByLabelText("AI素材を選択"), {
      target: {
        files: [
          new File(["wav"], "first.wav", { type: "audio/wav" }),
          new File(["wav"], "second.wav", { type: "audio/wav" }),
        ],
      },
    });
    const panel = await screen.findByRole("region", { name: "AI素材整理の進捗" });
    expect(await within(panel).findByText("先の音声")).toBeVisible();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(
      true,
    );
    // 工程の内訳は各行の詳細で確認する（一覧は1行に収める）。
    fireEvent.click(
      within(panel).getByRole("button", { name: "先の音声の詳細を表示" }),
    );
    const steps = await within(panel).findByRole("list", { name: "処理工程" });
    expect(within(steps).getAllByText("サーバー")).toHaveLength(2);
    expect(within(steps).queryByText("クラウド")).toBeNull();
    expect(within(steps).queryByText(/文字起こし|自動命名|全体補正/)).toBeNull();
    expect(within(panel).queryByRole("button", { name: "最小化" })).toBeNull();
    // 処理中が残る間は、閉じても1行に畳むだけでパネルは残る。
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    expect(within(panel).getByRole("button", { name: "詳細を表示" })).toBeVisible();
    expect(panel).toBeVisible();
    finishSecondUpload?.();
    await waitFor(() => expect(mocks.queueAudioJobs).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(queryClient.getQueryData(["audio-organizing", 13, undefined])).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 91, state: "completed" }),
        ]),
      ),
    );
    expect(within(panel).getByText("1 / 2 件完了")).toBeVisible();
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    expect(within(panel).getByText("0 / 1 件完了")).toBeVisible();
    fireEvent.click(within(panel).getByRole("button", { name: "詳細を表示" }));
    expect(within(panel).getByText("後の音声")).toBeVisible();
    expect(within(panel).queryByText("先の音声")).not.toBeInTheDocument();

    mocks.fetchAudioJobs.mockResolvedValue([
      { ...makeJob(91), state: "completed" },
      { ...makeJob(92), state: "completed" },
    ]);
    await act(() =>
      queryClient.refetchQueries({ queryKey: ["audio-organizing", 13, undefined] }),
    );
    expect(await within(panel).findByText("1 / 1 件完了")).toBeVisible();
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    expect(panel).not.toBeInTheDocument();
  });

  it("restores waiting for transcription quota without exposing the provider", async () => {
    const options = { detection: "silence", transcription: "cloud", gemini: false };
    mocks.fetchAudioJobs.mockResolvedValue([
      {
        id: 191,
        source_id: 90,
        source_name: "利用枠待ちの音声",
        state: "completed",
        output_folder_id: 40,
        processing_options: options,
        generated_count: 2,
        transcribed_count: 1,
        analysis_running: true,
        analysis_waiting_for_quota: true,
      },
    ]);
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      audio_organizing: options,
    });
    const panel = await screen.findByRole("region", { name: "AI素材整理の進捗" });

    expect(await within(panel).findByText("利用枠の回復待ち")).toBeVisible();
    expect(within(panel).getByText(/利用枠が回復すると自動で再開します/)).toBeVisible();
    expect(
      within(panel).queryByText(/Whisper|Gemini|バッチ|RPM|TPM|RPD/),
    ).not.toBeInTheDocument();
    expect(within(panel).queryByText("失敗")).not.toBeInTheDocument();
  });

  it("shows a naming wait as resuming at the reported time and keeps finished steps", async () => {
    const options = { detection: "silence", transcription: "cloud", gemini: true };
    const resumes = new Date(Date.now() + 2 * 60 * 60 * 1000);
    mocks.fetchAudioJobs.mockResolvedValue([
      {
        id: 192,
        source_id: 91,
        source_name: "命名待ちの音声",
        state: "completed",
        output_folder_id: 40,
        processing_options: options,
        generated_count: 2,
        transcribed_count: 2,
        naming_count: 1,
        failed_count: 0,
        analysis_running: true,
        quota_wait: { stages: ["naming"], resumes_at: resumes.toISOString() },
      },
    ]);
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      audio_organizing: options,
    });
    const panel = await screen.findByRole("region", { name: "AI素材整理の進捗" });

    expect(await within(panel).findByText("利用枠の回復待ち")).toBeVisible();
    const label = resumes.toLocaleString(
      "ja-JP",
      resumes.toDateString() === new Date().toDateString()
        ? { hour: "2-digit", minute: "2-digit" }
        : { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" },
    );
    expect(
      within(panel).getByText(new RegExp(`${label}ごろに自動で再開します`)),
    ).toBeVisible();
    expect(
      within(panel).getByText(/完了した工程と作成済みの素材はそのまま残ります/),
    ).toBeVisible();
    expect(
      within(panel).getByText(/利用枠待ち/, { selector: ".visually-hidden" }),
    ).toBeInTheDocument();
    expect(within(panel).queryByText(/Gemini|RPM|TPM|RPD/)).not.toBeInTheDocument();
    expect(within(panel).queryByText("失敗")).not.toBeInTheDocument();

    // 待機を取り消すと、失敗ではなく「取り消し」になり、再開できる。
    mocks.cancelAudioQuotaWait.mockResolvedValue(undefined);
    mocks.retryAudioTranscription.mockResolvedValue(undefined);
    mocks.fetchAudioJobs.mockResolvedValue([
      {
        id: 192,
        source_id: 91,
        source_name: "命名待ちの音声",
        state: "completed",
        output_folder_id: 40,
        processing_options: options,
        generated_count: 2,
        transcribed_count: 2,
        naming_count: 1,
        failed_count: 1,
        analysis_running: false,
        quota_wait: null,
        quota_wait_cancelled: true,
        transcription_retryable: true,
      },
    ]);
    fireEvent.click(within(panel).getByRole("button", { name: "待機を取り消す" }));
    await waitFor(() =>
      expect(mocks.cancelAudioQuotaWait).toHaveBeenCalledWith(13, 192),
    );
    expect(await within(panel).findByText("取り消し")).toBeVisible();
    expect(within(panel).getByText(/利用枠の回復待ちを取り消しました/)).toBeVisible();
    expect(within(panel).queryByText("失敗")).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "再開" }));
    await waitFor(() =>
      expect(mocks.retryAudioTranscription).toHaveBeenCalledWith(13, 192),
    );
  });

  it("restores the persisted failure after reload without marking its hidden steps active", async () => {
    const options = { detection: "silence", transcription: "none", gemini: false };
    mocks.fetchAudioJobs.mockResolvedValue([
      {
        id: 190,
        source_id: 90,
        source_name: "失敗した音声",
        state: "failed",
        split_stage: "generating",
        output_folder_id: null,
        processing_options: options,
        analysis_running: true,
        failure: { stage: "split", code: "source_unavailable", retryable: false },
      },
    ]);
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      audio_organizing: options,
    });
    const panel = await screen.findByRole("region", { name: "AI素材整理の進捗" });
    expect(
      await within(panel).findByRole("heading", { name: "素材分割に失敗しました" }),
    ).toBeVisible();
    expect(within(panel).queryByText("処理中")).toBeNull();
    expect(within(panel).queryByRole("button", { name: /再試行|再開/ })).toBeNull();
    expect(
      within(panel).getByText("完了", { selector: ".visually-hidden" }),
    ).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    await act(() =>
      queryClient.refetchQueries({ queryKey: ["audio-organizing", 13, undefined] }),
    );
    expect(panel).not.toBeInTheDocument();
    expect(mocks.detectBrowserSpeech).not.toHaveBeenCalled();
  });

  it("keeps a closed failure hidden after reload until the job is retried", async () => {
    const options = { detection: "silence", transcription: "cloud", gemini: false };
    const failed = {
      id: 195,
      source_id: 95,
      source_name: "閉じた失敗",
      state: "failed",
      split_stage: "generating",
      output_folder_id: null,
      processing_options: options,
      failure: { stage: "split", code: "source_unavailable", retryable: false },
    };
    mocks.fetchAudioJobs.mockResolvedValue([failed]);
    const first = renderDrivePage("/organizations/13/drive");
    first.queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      audio_organizing: options,
    });
    const panel = await screen.findByRole("region", { name: "AI素材整理の進捗" });
    expect(await within(panel).findByText("閉じた失敗")).toBeVisible();
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    expect(panel).not.toBeInTheDocument();
    // 開き直しても表示するものが無いので、進捗を表示するボタンも出さない。
    expect(
      screen.queryByRole("button", { name: "AI素材整理の進捗を表示" }),
    ).not.toBeInTheDocument();
    first.unmount();

    // 再読み込み後も、閉じた失敗は履歴から再表示しない。
    mocks.fetchAudioJobs.mockClear();
    const reloaded = renderDrivePage("/organizations/13/drive");
    reloaded.queryClient.setQueryData(
      ["organization-audio-preferences", undefined, 13],
      { audio_organizing: options },
    );
    await waitFor(() => expect(mocks.fetchAudioJobs).toHaveBeenCalled());
    await act(() =>
      reloaded.queryClient.refetchQueries({
        queryKey: ["audio-organizing", 13, undefined],
      }),
    );
    expect(
      screen.queryByRole("region", { name: "AI素材整理の進捗" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "AI素材整理の進捗を表示" }),
    ).not.toBeInTheDocument();

    // 再試行で処理が再開したら表示し、再び失敗したらその失敗も表示する。
    mocks.fetchAudioJobs.mockResolvedValue([
      { ...failed, state: "running", failure: null },
    ]);
    await act(() =>
      reloaded.queryClient.refetchQueries({
        queryKey: ["audio-organizing", 13, undefined],
      }),
    );
    const resumed = await screen.findByRole("region", { name: "AI素材整理の進捗" });
    expect(within(resumed).getByText("閉じた失敗")).toBeVisible();
    mocks.fetchAudioJobs.mockResolvedValue([failed]);
    await act(() =>
      reloaded.queryClient.refetchQueries({
        queryKey: ["audio-organizing", 13, undefined],
      }),
    );
    expect(
      await within(resumed).findByRole("heading", { name: "素材分割に失敗しました" }),
    ).toBeVisible();
  });

  it("tracks the whole collection separately and retries only the final review", async () => {
    const job = {
      id: 60,
      source_id: 40,
      source_name: "元音声",
      state: "completed",
      output_folder_id: 44,
      generated_count: 2,
      transcribed_count: 2,
      naming_count: 2,
      processing_options: { transcription: "cloud", gemini: true },
      collection_review: { state: "running", error_code: null },
    };
    mocks.fetchAudioJobs.mockResolvedValue([
      { ...job, state: "running", generated_count: 0, collection_review: null },
    ]);
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      audio_organizing: { detection: "silence", transcription: "cloud", gemini: true },
    });
    const panel = await screen.findByRole("region", { name: "AI素材整理の進捗" });
    const timeline = within(panel).getByRole("group", {
      name: "元音声の文字起こし区間",
    });
    expect(within(timeline).getByText("素材分割の完了を待っています。")).toBeVisible();
    expect(within(timeline).getByText(/文字起こし完了位置/)).toBeVisible();
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    mocks.fetchAudioJobs.mockResolvedValue([job]);
    await act(() =>
      queryClient.refetchQueries({ queryKey: ["audio-organizing", 13, undefined] }),
    );
    expect(within(panel).getByRole("button", { name: "詳細を表示" })).toBeVisible();
    expect(timeline).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole("button", { name: "詳細を表示" }));
    expect(
      await within(panel).findByText("素材群全体の表記と命名を補正しています。"),
    ).toBeVisible();
    expect(within(panel).getByText("0 / 1 件完了")).toBeVisible();
    expect(
      within(panel).getByRole("link", { name: "保存先フォルダを開く" }),
    ).toHaveAttribute("href", "/organizations/13/drive/folder/44");
    mocks.fetchAudioJobs.mockResolvedValue([
      {
        ...job,
        collection_review: { state: "waiting", error_code: "provider_rpm_limit" },
      },
    ]);
    await act(() =>
      queryClient.refetchQueries({ queryKey: ["audio-organizing", 13, undefined] }),
    );
    expect(
      await within(panel).findByText(
        "しばらく待ってから全体補正を自動で再試行します。",
      ),
    ).toBeVisible();
    expect(within(panel).queryByText(/gemini/i)).not.toBeInTheDocument();
    expect(within(panel).getByText("0 / 1 件完了")).toBeVisible();
    mocks.fetchAudioJobs.mockResolvedValue([
      {
        ...job,
        collection_review: { state: "failed", error_code: "review_apply_failed" },
      },
    ]);
    await act(() =>
      queryClient.refetchQueries({ queryKey: ["audio-organizing", 13, undefined] }),
    );
    const retry = await within(panel).findByRole("button", {
      name: "全体補正を再試行",
    });
    let finishRetry: (() => void) | undefined;
    mocks.retryAudioCollection.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishRetry = resolve;
        }),
    );
    fireEvent.click(retry);
    await waitFor(() => expect(retry).toBeDisabled());
    fireEvent.click(within(panel).getByRole("button", { name: "閉じる" }));
    expect(screen.queryByRole("region", { name: "AI素材整理の進捗" })).toBeNull();

    mocks.fetchAudioJobs.mockResolvedValue([
      { ...job, collection_review: { state: "applying", error_code: null } },
    ]);
    finishRetry?.();
    expect(await screen.findByText("素材群の補正結果を反映しています。")).toBeVisible();
    expect(mocks.retryAudioCollection).toHaveBeenCalledExactlyOnceWith(13, 60);
    expect(mocks.queueAudioJobs).not.toHaveBeenCalled();
  });

  it("marks each unfinished AI segment even after it is renamed and removes the mark when complete", async () => {
    const item = {
      parent_id: 44,
      item_type: "file",
      extension: "mp3",
      organization_id: 13,
    };
    const renamed = {
      ...item,
      id: 50,
      name: "001_到着案内".repeat(12),
      ai_collection_pending: true,
    };
    const pending = {
      ...item,
      id: 51,
      name: "segment_002",
      ai_collection_pending: true,
    };
    const ordinary = { ...item, id: 52, name: "別の音声" };
    mocks.fetchDriveItems.mockResolvedValue([renamed, pending, ordinary]);
    const { queryClient } = renderDrivePage("/organizations/13/drive/folder/42");
    const name = await screen.findByTitle(`${renamed.name}.mp3`);
    const row = name.closest("tr")!;
    const badge = within(row).getByTitle("AI全体補正が未完了");
    const actionMenu = within(row).getByRole("button", {
      name: `${renamed.name}の操作メニュー`,
    });
    expect(name).toHaveClass("file-name");
    expect(name.nextElementSibling).toBe(badge);
    expect(name.closest(".file-name-cell")).toContainElement(badge);
    expect(actionMenu.closest("td")).not.toContainElement(badge);
    expect(screen.getAllByTitle("AI全体補正が未完了")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "画像プレビュー" }));
    const tile = (await screen.findByTitle(`${renamed.name}.mp3`)).closest("article")!;
    const tileName = within(tile).getByTitle(`${renamed.name}.mp3`);
    expect(tileName.nextElementSibling).toBe(
      within(tile).getByTitle("AI全体補正が未完了"),
    );
    fireEvent.click(screen.getByRole("button", { name: "ファイル" }));
    mocks.fetchDriveItems.mockResolvedValue([
      { ...renamed, ai_collection_pending: undefined },
      { ...pending, ai_collection_pending: undefined },
      ordinary,
    ]);
    await act(() =>
      queryClient.refetchQueries({ queryKey: ["drive-items", 13, "list"] }),
    );
    await waitFor(() => expect(screen.queryByTitle("AI全体補正が未完了")).toBeNull());
  });

  it("keeps a different audio file actionable while hiding a duplicate and explains zero-output jobs", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 41, name: "確認中", item_type: "file", extension: "mp3" },
      { id: 42, name: "まだ未処理", item_type: "file", extension: "mp3" },
    ]);
    const running = {
      id: 51,
      source_id: 41,
      source_name: "確認中",
      state: "running",
      processing_options: { transcription: "none", gemini: false },
      generated_count: 0,
    };
    const empty = { ...running, id: 50, source_id: 40, source_name: "環境音" };
    mocks.fetchAudioJobs.mockResolvedValue([running, empty]);
    localStorage.setItem(
      "drive-audio-settings:13:undefined",
      JSON.stringify({
        scope: "split",
        output: "split",
        mode: null,
        model: null,
        destination: "current",
        folderId: null,
        folderName: "",
        folderMode: "none",
      }),
    );
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      audio_organizing: { detection: "silence", transcription: "none", gemini: false },
    });
    fireEvent.click(await screen.findByRole("button", { name: "詳細を表示" }));
    expect(await screen.findByText("0 / 2 件完了")).toBeVisible();
    mocks.fetchAudioJobs.mockResolvedValue([
      running,
      empty,
      { ...empty, state: "completed" },
      { ...empty, id: 49, source_name: "以前の素材", state: "completed" },
    ]);
    await act(() =>
      queryClient.refetchQueries({ queryKey: ["audio-organizing", 13, undefined] }),
    );
    // 完了したものは既定で折りたたむ。
    fireEvent.click(await screen.findByRole("button", { name: "完了 1 件を表示" }));
    expect(await screen.findByText(/素材は生成されていません/)).toBeInTheDocument();
    expect(screen.getByText("1 / 2 件完了")).toBeVisible();
    expect(screen.getAllByText("環境音")).toHaveLength(1);
    expect(screen.queryByText("以前の素材")).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    const first = await screen.findByRole("button", { name: "確認中の操作メニュー" });
    fireEvent.click(first);
    expect(screen.getByRole("menuitem", { name: "AIで素材を整理" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "まだ未処理の操作メニュー" }));
    expect(screen.getByRole("menuitem", { name: "AIで素材を整理" })).toBeEnabled();
    const submitted = { ...running, id: 52, source_id: 42, source_name: "次の整理" };
    mocks.queueAudioJobs.mockImplementationOnce(() => {
      mocks.fetchAudioJobs.mockResolvedValue([
        submitted,
        running,
        { ...empty, state: "completed" },
      ]);
      return Promise.resolve([submitted]);
    });
    fireEvent.click(screen.getByRole("menuitem", { name: "AIで素材を整理" }));
    expect(await screen.findByText("次の整理")).toBeVisible();
    expect(screen.queryByText("環境音")).not.toBeInTheDocument();
    expect(screen.getByText("0 / 2 件完了")).toBeVisible();
  });

  it("disables audio organizing for a mixed selection and explains why", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 41, name: "放送", item_type: "file", extension: "mp3" },
      { id: 42, name: "文書", item_type: "file", extension: "txt" },
    ]);
    mocks.fetchAudioJobs.mockResolvedValue([]);
    const { queryClient } = renderDrivePage("/organizations/13/drive");
    queryClient.setQueryData(["organization-audio-preferences", undefined, 13], {
      audio_organizing: { detection: "silence", transcription: "none", gemini: false },
    });
    fireEvent.click(await screen.findByLabelText("放送を選択"));
    fireEvent.click(screen.getByLabelText("文書を選択"));
    expect(
      screen.getByRole("button", { name: /AIで素材を整理.*ファイルだけ/ }),
    ).toBeDisabled();
  });

  it("selects and clears every current item from the header checkbox", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "a", item_type: "file", extension: "txt" },
      { id: 2, parent_id: null, name: "b", item_type: "file", extension: "txt" },
      { id: 3, parent_id: null, name: "folder", item_type: "directory" },
    ]);
    renderDrivePage("/drive");

    const selectAll = await screen.findByLabelText("現在の一覧をすべて選択");
    fireEvent.click(selectAll);

    expect(screen.getByText("3件選択中")).toBeInTheDocument();
    expect(screen.getByLabelText("aを選択")).toBeChecked();
    expect(screen.getByLabelText("bを選択")).toBeChecked();
    expect(screen.getByLabelText("folderを選択")).toBeChecked();

    fireEvent.click(selectAll);

    expect(screen.queryByText("3件選択中")).not.toBeInTheDocument();
    expect(screen.getByLabelText("aを選択")).not.toBeChecked();
    expect(screen.getByLabelText("bを選択")).not.toBeChecked();
    expect(screen.getByLabelText("folderを選択")).not.toBeChecked();
  });

  it("shows an indeterminate header checkbox when only part of the current items are selected", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "a", item_type: "file", extension: "txt" },
      { id: 2, parent_id: null, name: "b", item_type: "file", extension: "txt" },
    ]);
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByLabelText("aを選択"));

    const selectAll = screen.getByLabelText("現在の一覧をすべて選択");
    expect(selectAll).not.toBeChecked();
    expect((selectAll as HTMLInputElement).indeterminate).toBe(true);
  });

  it("header selection targets the full items list rather than only rendered virtual rows", async () => {
    mocks.fetchDriveItems.mockResolvedValue(
      Array.from({ length: 30 }, (_, index) => ({
        id: index + 1,
        parent_id: null,
        name: `item-${index + 1}`,
        item_type: "file" as const,
        extension: "txt",
      })),
    );
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByLabelText("現在の一覧をすべて選択"));

    expect(screen.getByText("30件選択中")).toBeInTheDocument();
  });

  it("moves only the dragged item when it is not selected", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "selected", item_type: "file", extension: "txt" },
      { id: 2, parent_id: null, name: "dragged", item_type: "file", extension: "txt" },
      { id: 3, parent_id: null, name: "folder", item_type: "directory" },
    ]);
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByLabelText("selectedを選択"));
    const source = driveItemDragAreaByName("dragged.txt");
    const target = screen.getByText("folder").closest("tr");
    if (!(source instanceof HTMLElement) || !(target instanceof HTMLElement)) {
      throw new Error("rows were not rendered");
    }

    const dataTransfer = driveItemDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() => {
      expect(mocks.bulkMove).toHaveBeenCalledWith(null, [2], 3);
    });
  });

  it("does not move when dropping on a file or itself", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "folder", item_type: "directory" },
      { id: 2, parent_id: null, name: "file", item_type: "file", extension: "txt" },
    ]);
    renderDrivePage("/drive");

    await screen.findByText("folder");
    const source = driveItemDragAreaByName("folder");
    const fileTarget = screen.getByText("file.txt").closest("tr");
    if (!(source instanceof HTMLElement) || !(fileTarget instanceof HTMLElement)) {
      throw new Error("rows were not rendered");
    }

    const dataTransfer = driveItemDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.drop(fileTarget, { dataTransfer });
    fireEvent.drop(source, { dataTransfer });

    expect(mocks.bulkMove).not.toHaveBeenCalled();
  });

  it("does not treat external file drops as item moves", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 3, parent_id: null, name: "folder", item_type: "directory" },
    ]);
    renderDrivePage("/drive");
    const target = (await screen.findByText("folder")).closest("tr");
    if (!(target instanceof HTMLElement)) throw new Error("row was not rendered");

    fireEvent.drop(target, {
      dataTransfer: dataTransferWithFiles([
        new File(["content"], "external.txt", { type: "text/plain" }),
      ]),
    });

    expect(mocks.bulkMove).not.toHaveBeenCalled();
  });

  it("shows a resolvable name conflict without copy controls when drag move fails with 409", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    mocks.bulkMove.mockRejectedValueOnce(
      new ApiError(
        409,
        "同じ名前のファイルが移動先に存在します",
        [],
        "duplicate_name",
        "/api/v1/drive_items/bulk_move",
        "name",
        "sample.mp4",
        "request-409",
        { conflicting_name: "sample.mp4" },
      ),
    );
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "sample", item_type: "file", extension: "mp4" },
      { id: 2, parent_id: null, name: "納品データ", item_type: "directory" },
    ]);
    renderDrivePage("/drive");

    await screen.findByText("sample.mp4");
    const source = driveItemDragAreaByName("sample.mp4");
    const target = screen.getByText("納品データ").closest("tr");
    if (!(source instanceof HTMLElement) || !(target instanceof HTMLElement)) {
      throw new Error("rows were not rendered");
    }

    const dataTransfer = driveItemDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    expect(
      await screen.findAllByText("同じ名前のファイルが移動先に存在します"),
    ).not.toHaveLength(0);
    expect(
      screen.getByText("別名を指定すると同じ操作を再実行できます。"),
    ).toBeInTheDocument();
    expect(screen.queryByText("エラー内容をコピー")).not.toBeInTheDocument();
    expect(screen.queryByText(/Request ID:/)).not.toBeInTheDocument();
    expect(writeText).not.toHaveBeenCalled();
  });

  it("shows and copies a reportable error when drag move fails unexpectedly", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    mocks.bulkMove.mockRejectedValueOnce(
      new ApiError(
        500,
        "サーバーで処理に失敗しました",
        [],
        "internal_error",
        "/api/v1/drive_items/bulk_move",
        undefined,
        undefined,
        "request-500",
      ),
    );
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "sample", item_type: "file", extension: "mp4" },
      { id: 2, parent_id: null, name: "納品データ", item_type: "directory" },
    ]);
    renderDrivePage("/drive");

    await screen.findByText("sample.mp4");
    const source = driveItemDragAreaByName("sample.mp4");
    const target = screen.getByText("納品データ").closest("tr");
    if (!(source instanceof HTMLElement) || !(target instanceof HTMLElement)) {
      throw new Error("rows were not rendered");
    }

    const dataTransfer = driveItemDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    expect(await screen.findAllByText("サーバーで処理に失敗しました")).not.toHaveLength(
      0,
    );
    fireEvent.click(screen.getByText("エラー内容をコピー"));

    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const copied = writeText.mock.calls[0]?.[0] as string;
    expect(copied).toContain("操作: ドラッグ移動");
    expect(copied).toContain("HTTPステータス: 500");
    expect(copied).toContain("APIパス: /api/v1/drive_items/bulk_move");
    expect(copied).toContain("Request ID: request-500");
    expect(copied).toContain("移動先: 納品データ");
  });

  it("opens the move dialog from the item menu and moves to root", async () => {
    mocks.fetchDriveItems.mockImplementation(
      (_organizationId: number | null, parentId: number | null) => {
        if (parentId === 10) return Promise.resolve([]);
        return Promise.resolve([
          { id: 1, parent_id: 10, name: "clip", item_type: "file", extension: "mp4" },
        ]);
      },
    );
    mocks.fetchDriveItem.mockResolvedValue({
      id: 10,
      parent_id: null,
      name: "素材",
      item_type: "directory",
      breadcrumbs: [
        { id: null, name: "ドライブ" },
        { id: 10, name: "素材" },
      ],
    });
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByRole("button", { name: "clipの操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "移動" }));

    expect(await screen.findByText("1件の項目を移動")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ドライブへ" }));
    fireEvent.click(screen.getByRole("button", { name: "ここに移動" }));

    await waitFor(() => {
      expect(mocks.bulkMove).toHaveBeenCalledWith(null, [1], null);
    });
  });

  it("renders the action menu in a portal without being clipped by the list", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "clip", item_type: "file", extension: "mp4" },
      { id: 2, parent_id: null, name: "next", item_type: "file", extension: "txt" },
    ]);
    mockMenuRects({ anchorTop: 120, anchorBottom: 160, anchorRight: 420 });
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByRole("button", { name: "clipの操作メニュー" }));
    const menu = await screen.findByRole("menu");

    expect(menu.parentElement).toBe(document.body);
    expect(menu).toHaveAttribute("data-placement", "bottom");
    expect(menu).toHaveStyle({ visibility: "visible" });
    expect(Number.parseFloat(menu.style.top)).toBeGreaterThan(160);
  });

  it("opens the action menu upward near the viewport bottom", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "last", item_type: "file", extension: "txt" },
    ]);
    mockMenuRects({ anchorTop: 560, anchorBottom: 596, anchorRight: 780 });
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByRole("button", { name: "lastの操作メニュー" }));
    const menu = await screen.findByRole("menu");

    expect(menu).toHaveAttribute("data-placement", "top");
    expect(Number.parseFloat(menu.style.top)).toBeLessThan(560);
  });

  it("keeps the action menu inside the right viewport edge", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "right", item_type: "file", extension: "txt" },
    ]);
    mockMenuRects({ anchorTop: 120, anchorBottom: 160, anchorRight: 820 });
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByRole("button", { name: "rightの操作メニュー" }));
    const menu = await screen.findByRole("menu");

    expect(Number.parseFloat(menu.style.left) + 168).toBeLessThanOrEqual(800 - 8);
  });

  it("closes the action menu on Escape, outside click, and scroll", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 1, parent_id: null, name: "clip", item_type: "file", extension: "mp4" },
    ]);
    mockMenuRects({ anchorTop: 120, anchorBottom: 160, anchorRight: 420 });
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByRole("button", { name: "clipの操作メニュー" }));
    expect(await screen.findByRole("menu")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "clipの操作メニュー" }));
    expect(await screen.findByRole("menu")).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "clipの操作メニュー" }));
    expect(await screen.findByRole("menu")).toBeInTheDocument();
    fireEvent.scroll(window);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("opens the move dialog from the selection toolbar and disables forbidden destinations", async () => {
    mocks.fetchDriveItems.mockImplementation(
      (_organizationId: number | null, parentId: number | null) => {
        if (parentId === null) {
          return Promise.resolve([
            { id: 10, parent_id: null, name: "parent", item_type: "directory" },
            { id: 20, parent_id: null, name: "destination", item_type: "directory" },
          ]);
        }
        if (parentId === 10) {
          return Promise.resolve([
            { id: 1, parent_id: 10, name: "folder", item_type: "directory" },
            { id: 2, parent_id: 10, name: "file", item_type: "file", extension: "txt" },
            { id: 3, parent_id: 10, name: "other", item_type: "directory" },
          ]);
        }
        return Promise.resolve([]);
      },
    );
    mocks.fetchDriveItem.mockResolvedValue({
      id: 10,
      parent_id: null,
      name: "parent",
      item_type: "directory",
      breadcrumbs: [
        { id: null, name: "ドライブ" },
        { id: 10, name: "parent" },
      ],
    });
    renderDrivePage("/drive/folder/10");

    fireEvent.click(await screen.findByLabelText("folderを選択"));
    fireEvent.click(screen.getByLabelText("fileを選択"));
    fireEvent.click(screen.getByRole("button", { name: "移動" }));

    expect(await screen.findByText("2件の項目を移動")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ここに移動" })).toBeDisabled();
    expect(screen.getByText("現在と同じ場所です。")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "ドライブへ" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "ここに移動" })).not.toBeDisabled();
    });
  });

  it("shows why restoring failed inside the restore dialog", async () => {
    mocks.fetchTrash.mockResolvedValue([
      { id: 38, parent_id: 42, name: "stale", item_type: "file", extension: "txt" },
    ]);
    mocks.restorePreview.mockResolvedValueOnce(
      restorePreviewResponse({
        itemId: 38,
        beforeName: "stale.txt",
        afterName: "stale (1).txt",
      }),
    );
    mocks.restoreDriveItem.mockRejectedValueOnce(
      new ApiError(403, "復元する権限がありません"),
    );
    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("staleを選択"));
    fireEvent.click(screen.getByRole("button", { name: "復元" }));
    const dialog = await screen.findByRole("dialog", { name: "復元内容の確認" });
    fireEvent.click(within(dialog).getByRole("button", { name: "復元実行" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "復元する権限がありません",
    );
  });

  it.each([
    {
      label: "deletion",
      path: "/drive",
      title: "ゴミ箱へ移動",
      open: "削除",
      confirm: "削除",
      request: () => mocks.deleteDriveItem,
    },
    {
      label: "permanent deletion",
      path: "/trash",
      title: "完全削除",
      open: "完全削除",
      confirm: "完全削除",
      request: () => mocks.purgeDriveItem,
    },
  ])(
    "shows why $label failed inside its dialog and forgets it when reopened",
    async ({ path, title, open, confirm, request }) => {
      const item = { id: 20, parent_id: null, name: "report", item_type: "file" };
      mocks.fetchDriveItems.mockResolvedValue([item]);
      mocks.fetchTrash.mockResolvedValue([item]);
      request().mockRejectedValue(new ApiError(403, "この操作の権限がありません"));
      renderDrivePage(path);

      fireEvent.click(await screen.findByLabelText("reportを選択"));
      const toolbar = screen.getByRole("region", { name: "選択中の項目を操作" });
      fireEvent.click(within(toolbar).getByRole("button", { name: open }));
      const dialog = await screen.findByRole("dialog", { name: title });
      fireEvent.click(within(dialog).getByRole("button", { name: confirm }));
      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        "この操作の権限がありません",
      );

      fireEvent.click(within(dialog).getByRole("button", { name: "キャンセル" }));
      fireEvent.click(within(toolbar).getByRole("button", { name: open }));
      expect(await screen.findByRole("dialog", { name: title })).toBe(dialog);
      expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("shows why creating a folder failed inside the folder dialog", async () => {
    mocks.createDirectory.mockRejectedValue(
      new ApiError(403, "フォルダを作成する権限がありません"),
    );
    renderDrivePage("/drive");
    fireEvent.click(
      await screen.findByRole("button", { name: "新規作成メニューを開く" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "新しいフォルダ" }));
    const dialog = await screen.findByRole("dialog", { name: "新しいフォルダ" });
    fireEvent.change(within(dialog).getByLabelText("名前"), {
      target: { value: "素材" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "作成" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "フォルダを作成する権限がありません",
    );
  });

  it("permanently deletes a selected trashed file after confirmation", async () => {
    mocks.fetchTrash.mockResolvedValue([
      {
        id: 20,
        parent_id: null,
        name: "report",
        item_type: "file",
        extension: "pdf",
      },
    ]);
    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("reportを選択"));
    fireEvent.click(screen.getAllByRole("button", { name: "完全削除" }).at(-1)!);

    expect(
      screen.getByText("「report」を完全に削除します。この操作は取り消せません。"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "完全削除" }).at(-1)!);

    await waitFor(() => {
      expect(mocks.purgeDriveItem).toHaveBeenCalledWith(null, 20);
    });
    await waitFor(() => {
      expect(mocks.fetchTrash.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("permanently deletes multiple selected trashed files", async () => {
    mocks.fetchTrash.mockResolvedValue([
      { id: 20, parent_id: null, name: "report", item_type: "file", extension: "pdf" },
      { id: 21, parent_id: null, name: "archive", item_type: "directory" },
    ]);
    renderDrivePage("/trash");

    fireEvent.click(await screen.findByLabelText("reportを選択"));
    fireEvent.click(screen.getByLabelText("archiveを選択"));
    fireEvent.click(screen.getAllByRole("button", { name: "完全削除" }).at(-1)!);

    expect(
      screen.getByText("選択した項目を完全に削除します。この操作は取り消せません。"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "完全削除" }).at(-1)!);

    await waitFor(() => {
      expect(mocks.bulkPurge).toHaveBeenCalledWith(null, [20, 21]);
      expect(mocks.purgeDriveItem).not.toHaveBeenCalled();
    });
  });

  it("creates a password-protected external share with server-generated password", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 20, parent_id: null, name: "report", item_type: "file", extension: "pdf" },
    ]);
    mocks.createExternalShare.mockResolvedValue({
      id: 12,
      name: "公開",
      share_url: "https://front.example/share/raw-token",
      folder_share_mode: "snapshot",
      allow_download: true,
      allow_bulk_download: true,
      password_required: true,
      generated_password: "G7mK9xT4pQ2wN8rC",
    });
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByLabelText("reportを選択"));
    fireEvent.click(screen.getByRole("button", { name: "外部公開" }));
    fireEvent.click(screen.getByLabelText("パスワード保護を有効にする"));
    fireEvent.click(screen.getByRole("button", { name: "公開リンクを作成" }));

    await waitFor(() => {
      expect(mocks.createExternalShare.mock.calls[0]?.[0]).toMatchObject({
        driveItemIds: [20],
        passwordProtected: true,
      });
    });
    expect(await screen.findByLabelText("生成されたパスワード")).toHaveValue(
      "G7mK9xT4pQ2wN8rC",
    );
    expect(
      screen.getByText(
        "このパスワードは再表示できません。安全な方法で共有してください。",
      ),
    ).toBeInTheDocument();
  });

  it("regenerates an external share password after confirmation", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 20, parent_id: null, name: "report", item_type: "file", extension: "pdf" },
    ]);
    mocks.createExternalShare.mockResolvedValue({
      id: 12,
      name: "公開",
      share_url: "https://front.example/share/raw-token",
      folder_share_mode: "snapshot",
      allow_download: true,
      allow_bulk_download: true,
      password_required: true,
      generated_password: "G7mK9xT4pQ2wN8rC",
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderDrivePage("/drive");

    fireEvent.click(await screen.findByLabelText("reportを選択"));
    fireEvent.click(screen.getByRole("button", { name: "外部公開" }));
    fireEvent.click(screen.getByLabelText("パスワード保護を有効にする"));
    fireEvent.click(screen.getByRole("button", { name: "公開リンクを作成" }));
    await screen.findByDisplayValue("G7mK9xT4pQ2wN8rC");

    fireEvent.click(screen.getByRole("button", { name: "パスワードを再発行" }));

    await waitFor(() => {
      expect(mocks.regenerateExternalSharePassword.mock.calls[0]?.[0]).toEqual({
        organizationId: null,
        id: 12,
      });
    });
    expect(await screen.findByDisplayValue("N3wPassw0rdValue")).toBeInTheDocument();
  });

  it("stops media when preview is closed or unmounted", async () => {
    const pause = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => undefined);
    const load = vi
      .spyOn(HTMLMediaElement.prototype, "load")
      .mockImplementation(() => undefined);
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 7,
        parent_id: null,
        name: "clip",
        item_type: "file",
        extension: "mp4",
        content_type: "video/mp4",
      },
    ]);
    const view = renderDrivePage("/drive");

    await screen.findByText("clip.mp4");
    clickCentralArea("clip.mp4");
    fireEvent.click(openDialogCloseButton("clip"));

    await waitFor(() => expect(pause).toHaveBeenCalled());
    expect(load).toHaveBeenCalled();

    await screen.findByText("clip.mp4");
    clickCentralArea("clip.mp4");
    view.unmount();

    expect(pause).toHaveBeenCalledTimes(2);
  });

  it("downloads a folder once and disables download controls while pending", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 9, parent_id: null, name: "資料", item_type: "directory" },
    ]);
    let finishDownload: (() => void) | undefined;
    mocks.downloadDriveItem.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishDownload = resolve;
        }),
    );
    renderDrivePage("/organizations/7/drive");

    const button = await screen.findByRole("button", {
      name: "資料をダウンロード",
    });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(mocks.downloadDriveItem).toHaveBeenCalledTimes(1);
    expect(mocks.downloadDriveItem).toHaveBeenCalledWith(7, 9);
    expect(screen.getByRole("button", { name: "資料をダウンロード中" })).toBeDisabled();

    finishDownload?.();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "資料をダウンロード" })).toBeEnabled(),
    );
  });

  it("shows the existing error UI when a download fails", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      { id: 3, parent_id: null, name: "broken", item_type: "file" },
    ]);
    mocks.downloadDriveItem.mockRejectedValue(
      new ApiError(500, "ZIPファイルを作成できませんでした"),
    );
    renderDrivePage("/drive");

    fireEvent.click(
      await screen.findByRole("button", { name: "brokenをダウンロード" }),
    );

    expect(
      await screen.findAllByText("ZIPファイルを作成できませんでした"),
    ).not.toHaveLength(0);
  });

  it("opens the create menu and supports keyboard navigation", async () => {
    renderDrivePage("/drive");

    fireEvent.click(
      await screen.findByRole("button", { name: "新規作成メニューを開く" }),
    );

    const menu = screen.getByRole("menu");
    const createFolder = within(menu).getByRole("menuitem", {
      name: "新しいフォルダ",
    });
    const uploadFiles = within(menu).getByRole("menuitem", {
      name: "ファイルをアップロード",
    });

    await waitFor(() => expect(createFolder).toHaveFocus());
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(uploadFiles).toHaveFocus();
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(createFolder).toHaveFocus();
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("aligns the create menu to the left edge unless it would overflow", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
    const viewport = document.documentElement;
    const previousWidth = Object.getOwnPropertyDescriptor(viewport, "clientWidth");
    Object.defineProperty(viewport, "clientWidth", { configurable: true, value: 800 });
    let anchorLeft = 75;
    let anchorTop = 60;
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function rect(this: HTMLElement) {
        if (this.classList.contains("create-menu")) {
          return domRect({
            top: 0,
            left: 0,
            right: 224,
            bottom: 120,
            width: 224,
            height: 120,
          });
        }
        if (this.getAttribute("aria-label") === "新規作成メニューを開く") {
          return domRect({
            top: anchorTop,
            left: anchorLeft,
            right: anchorLeft + 120,
            bottom: anchorTop + 40,
            width: 120,
            height: 40,
          });
        }
        return domRect({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
      });

    try {
      renderDrivePage("/drive");
      fireEvent.click(
        await screen.findByRole("button", { name: "新規作成メニューを開く" }),
      );

      const menu = screen.getByRole("menu");
      await waitFor(() => {
        expect(menu).toHaveStyle({ left: "75px", top: "106px" });
      });

      anchorLeft = 640;
      fireEvent(window, new Event("resize"));
      await waitFor(() => expect(menu).toHaveStyle({ left: "568px", top: "106px" }));
      anchorTop = 550;
      fireEvent(window, new Event("scroll"));
      await waitFor(() => expect(menu).toHaveStyle({ left: "568px", top: "424px" }));
    } finally {
      rectSpy.mockRestore();
      if (previousWidth) Object.defineProperty(viewport, "clientWidth", previousWidth);
      else Reflect.deleteProperty(viewport, "clientWidth");
    }
  });

  it("shows search result count without replacing the list UI", async () => {
    mocks.searchDriveItems.mockResolvedValue({
      data: [
        {
          id: 20,
          parent_id: null,
          parent_name: "ドライブ",
          name: "report",
          extension: "pdf",
          item_type: "file",
          owner_display_name: "佐藤",
          updated_at: "2026-07-14T18:20:00.000Z",
          file_size: 2400,
        },
      ],
      meta: { current_page: 1, per_page: 50, total_pages: 1, total_count: 2 },
    });

    renderDrivePage("/drive?q=report&scope=organization");

    expect(await screen.findByText("report.pdf")).toBeInTheDocument();
    expect(screen.getByText("2件見つかりました")).toBeInTheDocument();
    expect(
      screen.getByRole("table", { name: "ファイルとフォルダーの一覧" }),
    ).toBeInTheDocument();
  });

  it("通常一覧を維持したまま画像プレビュー表示へ切り替える", async () => {
    mocks.fetchDriveItems.mockResolvedValue([
      {
        id: 31,
        parent_id: null,
        name: "photo",
        extension: "jpg",
        item_type: "file",
        content_type: "image/jpeg",
        file_size: 2048,
      },
      {
        id: 32,
        parent_id: null,
        name: "movie",
        extension: "mp4",
        item_type: "file",
        content_type: "video/mp4",
        file_size: 4096,
      },
      {
        id: 33,
        parent_id: null,
        name: "document",
        extension: "pdf",
        item_type: "file",
        content_type: "application/pdf",
        file_size: 1024,
      },
    ]);

    renderDrivePage("/drive");

    expect(
      await screen.findByRole("table", { name: "ファイルとフォルダーの一覧" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "画像プレビュー" }));

    expect(screen.getByLabelText("画像プレビュー一覧")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "photo.jpg" })).toHaveAttribute(
      "src",
      "/thumbnail/31",
    );
    expect(screen.getByLabelText("動画")).toBeInTheDocument();
    expect(screen.getAllByTestId("thumbnail-fallback")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "ファイル" }));
    expect(
      screen.getByRole("table", { name: "ファイルとフォルダーの一覧" }),
    ).toBeInTheDocument();
  });

  describe("アップロード完了後の素材整理AIへの導線", () => {
    const preferences = {
      enabled: true,
      audio_organizing: { detection: "silence", transcription: "cloud", gemini: true },
      processing_modes: { drive: true, batch: true },
    };
    const file = (name: string) => new File(["x"], name);
    const action = () => screen.queryByRole("button", { name: "AIで素材を整理" });

    beforeEach(() => {
      mocks.fetchAudioJobs.mockResolvedValue([]);
      let id = 100;
      mocks.uploadFile.mockImplementation(({ file, name, parentId }) =>
        file.name.startsWith("失敗")
          ? Promise.reject(new Error("通信が中断されました。"))
          : Promise.resolve({
              id: ++id,
              parent_id: parentId,
              name,
              item_type: "file",
              extension: file.name.split(".").pop(),
            }),
      );
    });

    function open(value: object = preferences) {
      const view = renderDrivePage("/organizations/13/drive");
      view.queryClient.setQueryData(
        ["organization-audio-preferences", undefined, 13],
        value,
      );
      return view;
    }
    async function upload(container: HTMLElement, names: string[]) {
      fireEvent.drop(driveDropTarget(container), {
        dataTransfer: dataTransferWithFiles(names.map(file)),
      });
      await screen.findByText(`${names.length}件のアップロード処理が完了しました`);
      // 一覧の再取得まで終わると、次のアップロードを受け付ける。
      await waitFor(() => expect(fileInput(container)).toBeEnabled());
    }

    it("hands only the uploaded audio to the batch page without starting anything", async () => {
      const { container } = open();
      await upload(container, ["朝.mp3", "昼.WAV", "夜.flac", "台本.pdf", "失敗.mp3"]);
      expect(screen.getByText("対象の音声 3件")).toBeInTheDocument();
      fireEvent.click(action()!);

      const state = JSON.parse(
        (await screen.findByTestId("ai-batch-state")).textContent,
      ) as { batchHandoff: { organizationId: number; items: { name: string }[] } };
      expect(state.batchHandoff.organizationId).toBe(13);
      expect(state.batchHandoff.items.map(({ name }) => name)).toEqual([
        "朝",
        "昼",
        "夜",
      ]);
      expect(mocks.uploadFile).toHaveBeenCalledTimes(5);
      expect(mocks.queueAudioJobs).not.toHaveBeenCalled();
    });

    it("stays available in the details and adds audio that succeeds on retry", async () => {
      const { container } = open();
      mocks.uploadFile.mockRejectedValueOnce(new Error("通信が中断されました。"));
      await upload(container, ["朝.mp3", "昼.mp3"]);
      expect(screen.getByText("対象の音声 1件")).toBeInTheDocument();
      const panel = () =>
        within(screen.getByRole("region", { name: "アップロード進捗" }));
      fireEvent.click(panel().getByRole("button", { name: "詳細を表示" }));
      expect(action()).toBeInTheDocument();
      fireEvent.click(panel().getAllByRole("button", { name: "再試行" })[0]);
      expect(await screen.findByText("対象の音声 2件")).toBeInTheDocument();
    });

    it("appears only after every upload has finished", async () => {
      const finish: Array<() => void> = [];
      mocks.uploadFile.mockImplementation(
        ({ name }) =>
          new Promise((resolve) => {
            const id = 101 + finish.length;
            finish.push(() =>
              resolve({ id, name, item_type: "file", extension: "mp3" }),
            );
          }),
      );
      const { container } = open();
      fireEvent.drop(driveDropTarget(container), {
        dataTransfer: dataTransferWithFiles([file("朝.mp3"), file("昼.mp3")]),
      });
      await waitFor(() => expect(finish).toHaveLength(2));
      finish[0]();
      expect(await screen.findByText("1 / 2 件完了")).toBeInTheDocument();
      expect(action()).not.toBeInTheDocument();
      finish[1]();
      expect(await screen.findByText("対象の音声 2件")).toBeInTheDocument();
    });

    it.each([
      ["一括処理モードが無効", { processing_modes: { drive: true, batch: false } }],
      ["処理を開始する権限がない", { can_operate: false, audio_organizing: null }],
    ])("is hidden when %s", async (_reason, overrides) => {
      const { container } = open({ ...preferences, ...overrides });
      await upload(container, ["朝.mp3"]);
      expect(action()).not.toBeInTheDocument();
    });

    it("is hidden when no audio was uploaded", async () => {
      const { container } = open();
      await upload(container, ["台本.pdf", "失敗.mp3"]);
      expect(action()).not.toBeInTheDocument();
    });

    it("leaves out audio whose processing already started, even after it completed", async () => {
      mocks.fetchAudioJobs.mockResolvedValue([
        {
          id: 1,
          source_id: 101,
          state: "completed",
          error_code: null,
          output_folder_id: null,
          processing_options: { transcription: "none", gemini: false },
        },
      ]);
      const { container } = open();
      await waitFor(() => expect(mocks.fetchAudioJobs).toHaveBeenCalled());
      await upload(container, ["朝.mp3", "昼.mp3"]);
      expect(await screen.findByText("対象の音声 1件")).toBeInTheDocument();
    });

    it("leaves out audio uploaded for AI processing", async () => {
      mocks.queueAudioJobs.mockRejectedValue(new Error("登録できませんでした。"));
      open();
      fireEvent.change(await screen.findByLabelText("AI素材を選択"), {
        target: { files: [file("朝.mp3")] },
      });
      await screen.findByText("1件のアップロード処理が完了しました");
      await waitFor(() => expect(mocks.queueAudioJobs).toHaveBeenCalled());
      await waitFor(() => expect(screen.getByLabelText("AI素材を選択")).toBeEnabled());
      expect(action()).not.toBeInTheDocument();
    });

    it("does not offer audio uploaded to another organization", async () => {
      const { container, queryClient } = open();
      queryClient.setQueryData(
        ["organization-audio-preferences", undefined, 14],
        preferences,
      );
      await upload(container, ["朝.mp3"]);
      expect(action()).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "組織14へ" }));
      await waitFor(() => expect(mocks.fetchDriveItems).toHaveBeenCalledWith(14, null));
      expect(
        screen.getByText("1件のアップロード処理が完了しました"),
      ).toBeInTheDocument();
      expect(action()).not.toBeInTheDocument();
    });
  });
});

function BatchStateProbe() {
  return <pre data-testid="ai-batch-state">{JSON.stringify(useLocation().state)}</pre>;
}

function OrganizationSwitch() {
  const navigate = useNavigate();
  return (
    <button onClick={() => void navigate("/organizations/14/drive")}>組織14へ</button>
  );
}

function renderDrivePage(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <OrganizationSwitch />
          <Routes>
            <Route
              path="/organizations/:organizationId/ai-batch"
              element={<BatchStateProbe />}
            />
            <Route path="/drive" element={<DrivePage />} />
            <Route path="/drive/folder/:folderId" element={<DrivePage />} />
            <Route path="/trash" element={<DrivePage mode="trash" />} />
            <Route
              path="/organizations/:organizationId/drive"
              element={<DrivePage />}
            />
            <Route
              path="/organizations/:organizationId/drive/folder/:folderId"
              element={<DrivePage />}
            />
            <Route
              path="/organizations/:organizationId/trash"
              element={<DrivePage mode="trash" />}
            />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );

  return { ...view, queryClient };
}

function driveDropTarget(container: HTMLElement) {
  const target = container.querySelector(".drive-page");
  if (!(target instanceof HTMLElement)) throw new Error("Drive page was not rendered.");
  return target;
}

function fileInput(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("File input was not rendered.");
  }
  return input;
}

function directoryInput(container: HTMLElement) {
  const input = container.querySelectorAll('input[type="file"]')[1];
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("Directory input was not rendered.");
  }
  return input;
}

function driveItemDragAreaByName(name: string) {
  const dragArea = screen
    .getAllByText(name)
    .map((element) => element.closest(".drive-item-info-action"))
    .find((element): element is HTMLElement => element instanceof HTMLElement);
  if (!(dragArea instanceof HTMLElement)) {
    throw new Error(`Drag area for ${name} was not rendered.`);
  }
  return dragArea;
}

function clickCentralArea(
  name: string,
  target: HTMLElement = driveItemDragAreaByName(name),
) {
  fireEvent.pointerDown(target, { clientX: 10, clientY: 10 });
  fireEvent.pointerUp(target, { clientX: 12, clientY: 12 });
}

function mockMenuRects({
  anchorTop,
  anchorBottom,
  anchorRight,
}: {
  anchorTop: number;
  anchorBottom: number;
  anchorRight: number;
}) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function rect(this: HTMLElement) {
      if (this.classList.contains("item-menu")) {
        return domRect({
          top: 0,
          left: 0,
          right: 168,
          bottom: 88,
          width: 168,
          height: 88,
        });
      }
      if (this.getAttribute("aria-label")?.endsWith("の操作メニュー")) {
        return domRect({
          top: anchorTop,
          left: anchorRight - 40,
          right: anchorRight,
          bottom: anchorBottom,
          width: 40,
          height: anchorBottom - anchorTop,
        });
      }
      return domRect({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
    },
  );
}

function domRect(input: {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}) {
  return {
    ...input,
    x: input.left,
    y: input.top,
    toJSON: () => input,
  } as DOMRect;
}

function dataTransferWithFiles(files: File[]) {
  return {
    types: ["Files"],
    files,
    items: files.map((file) => ({
      kind: "file",
      getAsFile: () => file,
    })),
  };
}

function dataTransferWithDirectory(name: string, files: File[]) {
  type MockFileEntry = {
    isFile: true;
    isDirectory: false;
    name: string;
    file: (success: (file: File) => void) => void;
  };

  const entries: MockFileEntry[] = files.map((file) => ({
    isFile: true,
    isDirectory: false,
    name: file.name,
    file: (success: (file: File) => void) => success(file),
  }));
  const chunks = [entries.slice(0, 100), entries.slice(100), []];
  let chunkIndex = 0;
  const directory = {
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => ({
      readEntries: (success: (entries: MockFileEntry[]) => void) => {
        success(chunks[chunkIndex] ?? []);
        chunkIndex += 1;
      },
    }),
  };

  return {
    types: ["Files"],
    files: [],
    items: [
      {
        kind: "file",
        getAsFile: () => null,
        webkitGetAsEntry: () => directory,
      },
    ],
  };
}

function deferredDirectoryDataTransfer(name: string, files: File[]) {
  type MockFileEntry = {
    isFile: true;
    isDirectory: false;
    name: string;
    file: (success: (file: File) => void) => void;
  };

  const entries: MockFileEntry[] = files.map((file) => ({
    isFile: true,
    isDirectory: false,
    name: file.name,
    file: (success: (file: File) => void) => success(file),
  }));
  const chunks = [entries, []];
  const pendingReads: Array<(entries: MockFileEntry[]) => void> = [];
  const directory = {
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => ({
      readEntries: (success: (entries: MockFileEntry[]) => void) => {
        pendingReads.push(success);
      },
    }),
  };

  return {
    dataTransfer: {
      types: ["Files"],
      files: [],
      items: [
        {
          kind: "file",
          getAsFile: () => null,
          webkitGetAsEntry: () => directory,
        },
      ],
    },
    resolveNextChunk: () => {
      const resolve = pendingReads.shift();
      if (!resolve) throw new Error("No pending directory read");
      resolve(chunks.shift() ?? []);
    },
  };
}

function restorePreviewResponse(
  input: {
    itemId?: number;
    beforeName?: string;
    afterName?: string | null;
    conflictType?:
      "none" | "name_conflict" | "missing_parent" | "name_conflict_and_missing_parent";
    resolution?:
      | "restore"
      | "rename"
      | "trash_existing"
      | "select_destination"
      | "restore_to_root"
      | "skip";
    beforeParentPath?: string | null;
    afterParentPath?: string | null;
    items?: ReturnType<typeof restorePreviewItem>[];
  } = {},
) {
  const items = input.items ?? [
    restorePreviewItem({
      itemId: input.itemId,
      beforeName: input.beforeName,
      afterName: input.afterName,
      conflictType: input.conflictType,
      resolution: input.resolution,
      beforeParentPath: input.beforeParentPath,
      afterParentPath: input.afterParentPath,
    }),
  ];
  return {
    confirmationToken: "preview-token",
    items,
    summary: {
      totalCount: items.length,
      conflictCount: items.filter((item) => item.conflictType !== "none").length,
      restorableCount: items.filter((item) => item.after.restorable).length,
      skippedCount: items.filter((item) => item.after.resolution === "skip").length,
      renameCount: items.filter(
        (item) => item.before.name !== item.after.name && item.after.name !== null,
      ).length,
      purgeExistingCount: items.filter((item) => item.after.existingItemWillBePurged)
        .length,
    },
  };
}

function restorePreviewItem(
  input: {
    itemId?: number;
    beforeName?: string;
    afterName?: string | null;
    conflictType?:
      "none" | "name_conflict" | "missing_parent" | "name_conflict_and_missing_parent";
    resolution?:
      | "restore"
      | "rename"
      | "trash_existing"
      | "select_destination"
      | "restore_to_root"
      | "skip";
    beforeParentPath?: string | null;
    afterParentPath?: string | null;
  } = {},
) {
  const conflictType = input.conflictType ?? "name_conflict";
  const resolution =
    input.resolution ?? (conflictType === "none" ? "restore" : "rename");
  return {
    itemId: input.itemId ?? 30,
    itemType: "file" as const,
    restoreTargetId: input.itemId ?? 30,
    conflictType,
    parentExists: !conflictType.includes("missing_parent"),
    existingItemId: conflictType.includes("name_conflict") ? 500 : null,
    existingItemType: conflictType.includes("name_conflict") ? ("file" as const) : null,
    recommendedResolution: resolution,
    autoRenamedName: input.afterName ?? null,
    childrenCount: 0,
    descendantConflictCount: 0,
    before: {
      name: input.beforeName ?? "conflict.txt",
      parentId: 42,
      parentPath: input.beforeParentPath ?? "/ドライブ/Reports",
      state: "trashed",
      restorable: conflictType === "none",
      reason:
        conflictType === "missing_parent"
          ? "元の復元先フォルダは削除されています"
          : conflictType.includes("name_conflict")
            ? "復元先に同名のファイルまたはフォルダーがあります"
            : null,
    },
    after: {
      name:
        input.afterName === undefined
          ? conflictType === "none"
            ? (input.beforeName ?? "conflict.txt")
            : "conflict (1).txt"
          : input.afterName,
      parentId: resolution === "restore_to_root" ? null : 42,
      parentPath: input.afterParentPath ?? "/ドライブ/Reports",
      restorable: resolution !== "skip",
      resolution,
      existingItemWillBePurged: false,
      existingItemWillBeTrashed: resolution === "trash_existing",
      existingItem:
        resolution === "trash_existing"
          ? {
              id: 500,
              itemType: "file" as const,
              name: "existing.txt",
              parentPath: "/ドライブ/Reports",
              purgeNote: "既存の項目はゴミ箱へ移動されます",
            }
          : null,
      state: resolution === "skip" ? "skipped" : "active",
      impact:
        resolution === "skip"
          ? "この項目は復元されません"
          : resolution === "trash_existing"
            ? "既存の項目をゴミ箱へ移動します"
            : resolution === "restore"
              ? "そのまま復元します"
              : "自動リネームして復元します",
    },
  };
}

function driveItemDataTransfer() {
  const store = new Map<string, string>();
  return {
    types: ["application/x-mitsubachi-drive-items"],
    effectAllowed: "move",
    dropEffect: "move",
    setData: vi.fn((type: string, value: string) => {
      store.set(type, value);
    }),
    getData: vi.fn((type: string) => store.get(type) ?? ""),
  };
}

function openDialogCloseButton(title: string) {
  const dialog = openDialog(title);
  const button = dialog?.querySelector('button[aria-label="閉じる"]');
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error("Open dialog close button was not rendered.");
  }
  return button;
}

function openDialog(title: string) {
  const dialog = Array.from(document.querySelectorAll("dialog")).find((element) =>
    element.textContent?.includes(title),
  );
  if (!(dialog instanceof HTMLDialogElement)) {
    throw new Error(`Open dialog was not rendered: ${title}`);
  }
  return dialog;
}
