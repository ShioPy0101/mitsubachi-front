import { describe, expect, it, vi } from "vitest";

import { API_BASE_URL } from "../api/client";
import {
  fetchDriveItems,
  checkDriveItemName,
  normalizeRestorePreview,
  purgeDriveItem,
  playbackUrl,
  previewUrl,
  streamUrl,
  uploadFile,
  downloadDriveItem,
  contentDispositionFilename,
} from "./api";

describe("drive api", () => {
  it("checks a drive item name without sending a file", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              available: false,
              name: "report",
              filename: "report.txt",
              parent_id: 42,
              extension: "txt",
              conflict: {
                field: "name",
                conflicting_name: "report.txt",
                duplicate_kind: "name",
                suggested_name: "report（1）",
                suggested_filename: "report（1）.txt",
              },
            }),
            { headers: { "Content-Type": "application/json" } },
          ),
        ),
      ),
    );

    await expect(
      checkDriveItemName({
        organizationId: 7,
        name: "report",
        itemType: "file",
        parentId: 42,
        extension: "txt",
      }),
    ).resolves.toMatchObject({ available: false });

    const [url, request] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe(
      `${API_BASE_URL}/api/v1/organizations/7/drive_items/check_name?name=report&item_type=file&parent_id=42&extension=txt`,
    );
    expect(request?.method ?? "GET").toBe("GET");
    expect(request?.body).toBeUndefined();
  });

  it("accepts array responses directly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Response(
            JSON.stringify([
              {
                id: 1,
                parent_id: null,
                name: "Reports",
                item_type: "directory",
              },
            ]),
            { headers: { "Content-Type": "application/json" } },
          ),
      ),
    );

    await expect(fetchDriveItems(7, null)).resolves.toHaveLength(1);
  });

  it("uploads multipart without setting json content type", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url) => {
        if (url === `${API_BASE_URL}/api/v1/csrf_token`) {
          return new Response(JSON.stringify({ csrf_token: "csrf" }), {
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            id: 1,
            parent_id: null,
            name: "quarterly.report",
            item_type: "file",
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    await uploadFile({
      organizationId: 7,
      file: new File(["content"], "quarterly.report.pdf", { type: "application/pdf" }),
      name: "quarterly.report",
      parentId: null,
      uploadSessionId: "123e4567-e89b-42d3-a456-426614174000",
      clientUploadId: "123e4567-e89b-42d3-a456-426614174001",
    });

    const [, request] = vi.mocked(fetch).mock.calls[1];
    expect(request?.body).toBeInstanceOf(FormData);
    expect((request?.headers as Headers).get("Content-Type")).toBeNull();
    expect((request?.headers as Headers).get("X-Upload-Session-ID")).toBe(
      "123e4567-e89b-42d3-a456-426614174000",
    );
    expect((request?.headers as Headers).get("X-Upload-ID")).toBe(
      "123e4567-e89b-42d3-a456-426614174001",
    );
  });

  it("does not send removed trash duplicate multipart field", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url) => {
        if (url === `${API_BASE_URL}/api/v1/csrf_token`) {
          return new Response(JSON.stringify({ csrf_token: "csrf" }), {
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            id: 1,
            parent_id: null,
            name: "report",
            item_type: "file",
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    await uploadFile({
      organizationId: 7,
      file: new File(["content"], "report.txt", { type: "text/plain" }),
      name: "report",
      parentId: 42,
    });

    const form = vi.mocked(fetch).mock.calls[1]?.[1]?.body as FormData;
    expect(form.has("replace_trashed_drive_item_id")).toBe(false);
    expect(form.get("parent_id")).toBe("42");
  });

  it("sends name conflict policy without content duplicate fields", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url) => {
        if (url === `${API_BASE_URL}/api/v1/csrf_token`) {
          return new Response(JSON.stringify({ csrf_token: "csrf" }), {
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            id: 1,
            parent_id: null,
            name: "report",
            item_type: "file",
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    await uploadFile({
      organizationId: 7,
      file: new File(["content"], "report.txt", { type: "text/plain" }),
      name: "report",
      parentId: 42,
      nameConflictAction: "auto_rename",
      uploadPolicy: {
        category: "duplicate_name",
        resolution: "auto_rename",
        scope: "batch",
        operationId: "operation-123",
      },
      operationId: "operation-123",
    });

    const form = vi.mocked(fetch).mock.calls[1]?.[1]?.body as FormData;
    expect(form.has("allow_duplicate_content")).toBe(false);
    expect(form.has("duplicate_content_action")).toBe(false);
    const uploadPolicy = form.get("upload_policy");
    expect(typeof uploadPolicy).toBe("string");
    expect(JSON.parse(uploadPolicy as string)).toEqual({
      category: "duplicate_name",
      resolution: "auto_rename",
      scope: "batch",
      operationId: "operation-123",
    });
    expect(form.get("name_conflict_action")).toBe("auto_rename");
    expect(form.get("operation_id")).toBe("operation-123");
  });

  it("downloads a folder ZIP using the UTF-8 filename from Content-Disposition", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(new Blob(["zip-content"], { type: "application/zip" }), {
            headers: {
              "Content-Type": "application/zip",
              "Content-Disposition":
                "attachment; filename=folder.zip; filename*=UTF-8''%E8%B3%87%E6%96%99%20%E9%9B%86.zip",
            },
          }),
        ),
      ),
    );
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:folder");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const append = vi.spyOn(document.body, "append");
    const click = vi.fn();
    const remove = vi.fn();
    const anchor = {
      href: "",
      click,
      remove,
    } as unknown as HTMLAnchorElement;
    vi.spyOn(document, "createElement").mockReturnValue(anchor);

    await downloadDriveItem(7, 10);

    expect(append).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    expect(remove).toHaveBeenCalled();
    expect(anchor.href).toBe("blob:folder");
    expect(anchor.download).toBe("資料 集.zip");
    expect(fetch).toHaveBeenCalledWith(
      `${API_BASE_URL}/api/v1/organizations/7/drive_items/10/download`,
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("does not save a JSON download error as a Blob", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({ error: { code: "not_found", message: "見つかりません" } }),
            { status: 404, headers: { "Content-Type": "application/json" } },
          ),
        ),
      ),
    );
    const createObjectURL = vi.spyOn(URL, "createObjectURL");

    await expect(downloadDriveItem(7, 10)).rejects.toMatchObject({
      status: 404,
      message: "見つかりません",
    });
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("prefers filename* and falls back safely for malformed encoding", () => {
    expect(
      contentDispositionFilename(
        "attachment; filename=plain.zip; filename*=UTF-8''folder%20name.zip",
      ),
    ).toBe("folder name.zip");
    expect(
      contentDispositionFilename("attachment; filename*=UTF-8''broken%ZZ.zip"),
    ).toBe("broken%ZZ.zip");
  });

  it("uses DELETE for irreversible trash purge", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url) => {
        if (url === `${API_BASE_URL}/api/v1/csrf_token`) {
          return new Response(JSON.stringify({ csrf_token: "csrf" }), {
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ message: "完全削除しました" }), {
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    await expect(purgeDriveItem(7, 20)).resolves.toMatchObject({
      message: "完全削除しました",
    });

    expect(vi.mocked(fetch).mock.calls[1]?.[0]).toBe(
      `${API_BASE_URL}/api/v1/organizations/7/drive_items/20/purge`,
    );
    expect(vi.mocked(fetch).mock.calls[1]?.[1]?.method).toBe("DELETE");
  });

  it("builds preview and stream URLs without internal paths", () => {
    expect(previewUrl(7, 1)).toBe(
      `${API_BASE_URL}/api/v1/organizations/7/drive_items/1/preview`,
    );
    expect(streamUrl(7, 1)).toBe(
      `${API_BASE_URL}/api/v1/organizations/7/drive_items/1/stream`,
    );
    expect(playbackUrl(7, 1)).toBe(
      `${API_BASE_URL}/api/v1/organizations/7/drive_items/1/playback`,
    );
  });

  it("treats retired content duplicate restore preview values as no conflict", () => {
    const preview = normalizeRestorePreview({
      items: [
        {
          item_id: 1,
          item_type: "file",
          restore_target_id: 10,
          conflict_type: "active_content_duplicate",
          parent_exists: true,
          existing_item_id: 20,
          recommended_resolution: "skip",
          children_count: 0,
          descendant_conflict_count: 0,
          before: {
            name: "child.txt",
            parent_id: 10,
            parent_path: "/ドライブ/folder",
            state: "trashed",
            restorable: false,
            reason: "組織内に同じ内容のファイルがあります",
          },
          after: {
            name: "child.txt",
            parent_id: 10,
            parent_path: "/ドライブ/folder",
            restorable: false,
            resolution: "skip",
            existing_item_will_be_purged: false,
            state: "skipped",
            impact: "同じ内容の有効なファイルがあるため復元できません",
          },
        },
      ],
      summary: {
        total_count: 1,
        conflict_count: 1,
        restorable_count: 0,
        skipped_count: 1,
        rename_count: 0,
        purge_existing_count: 0,
      },
    });

    expect(preview.items[0]?.conflictType).toBe("none");
  });
});
