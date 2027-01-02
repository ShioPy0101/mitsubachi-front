import { beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "../api/errors";
import { checkDriveItemName, uploadFile } from "./api";
import { uploadWithAutoRename } from "./uploadWithAutoRename";

vi.mock("./api");

const input = {
  organizationId: 13,
  file: new File(["a"], "録音.MP3"),
  name: "録音",
  parentId: 7,
  clientUploadId: "upload-id",
};
const item = { id: 50, name: "録音", item_type: "file" as const };
const conflict = () => new ApiError(409, "同名", [], "duplicate_name");
const check = (suggested?: string) => ({
  available: !suggested,
  name: "録音",
  filename: "録音.mp3",
  parent_id: 7,
  extension: "mp3",
  conflict: suggested ? { suggested_name: suggested } : null,
});
const sentNames = () => vi.mocked(uploadFile).mock.calls.map(([{ name }]) => name);

beforeEach(() => {
  vi.mocked(checkDriveItemName).mockReset().mockResolvedValue(check());
  vi.mocked(uploadFile).mockReset().mockResolvedValue(item);
});

it("空いていれば元の名前で、同名があれば番号を付けて一度だけ送る", async () => {
  await uploadWithAutoRename(input);
  vi.mocked(checkDriveItemName).mockResolvedValue(check("録音（1）"));
  await uploadWithAutoRename(input);
  expect(sentNames()).toEqual(["録音", "録音（1）"]);
  expect(checkDriveItemName).toHaveBeenLastCalledWith(
    expect.objectContaining({ name: "録音", parentId: 7, extension: "mp3" }),
  );
});

it("確かめた後に名前を取られたら、元の名前から選び直し、同じアップロードIDで送り直す", async () => {
  vi.mocked(checkDriveItemName)
    .mockResolvedValueOnce(check("録音（1）"))
    .mockResolvedValueOnce(check("録音（2）"));
  vi.mocked(uploadFile).mockRejectedValueOnce(conflict());
  await expect(uploadWithAutoRename(input)).resolves.toBe(item);
  expect(sentNames()).toEqual(["録音（1）", "録音（2）"]);
  expect(
    vi.mocked(uploadFile).mock.calls.map(([{ clientUploadId }]) => clientUploadId),
  ).toEqual(["upload-id", "upload-id"]);
  expect(vi.mocked(checkDriveItemName).mock.calls.map(([{ name }]) => name)).toEqual([
    "録音",
    "録音",
  ]);
});

it("競合が続けば諦め、競合以外の失敗は送り直さない", async () => {
  vi.mocked(uploadFile).mockImplementation(() => Promise.reject(conflict()));
  await expect(uploadWithAutoRename(input)).rejects.toMatchObject({
    code: "duplicate_name",
  });
  expect(uploadFile).toHaveBeenCalledTimes(5);

  vi.mocked(uploadFile)
    .mockReset()
    .mockRejectedValue(new ApiError(409, "処理中", [], "upload_in_progress"));
  await expect(uploadWithAutoRename(input)).rejects.toMatchObject({
    code: "upload_in_progress",
  });
  expect(uploadFile).toHaveBeenCalledOnce();
});

it("名前を確かめている間に中止されたら送らない", async () => {
  const abort = new AbortController();
  vi.mocked(checkDriveItemName).mockImplementation(() => {
    abort.abort();
    return Promise.resolve(check());
  });
  await expect(
    uploadWithAutoRename({ ...input, signal: abort.signal }),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(uploadFile).not.toHaveBeenCalled();
});
