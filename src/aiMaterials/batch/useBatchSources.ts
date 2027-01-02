import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";

import { driveItemSchema, type DriveItem } from "../../api/schemas";
import { useToast } from "../../components/ToastProvider";
import { driveKeys } from "../../drive/api";
import {
  encodeUploadMp3,
  isMp3EncodingTarget,
  requiresMp3Encoding,
} from "../../drive/mp3Encoding";
import {
  useForcedMp3Policy,
  useOrganizationUploadPolicy,
} from "../../organization/uploadPolicy";
import {
  UPLOAD_PARALLEL_LIMIT,
  createConcurrencyLimiter,
} from "../../drive/runWithConcurrency";
import { uploadWithAutoRename } from "../../drive/uploadWithAutoRename";
import { isSupportedAudioFile } from "../audioJobs";
import { formatAudioBytes } from "../audioLimits";

export type BatchSource = {
  key: string;
  name: string;
  size?: number | null;
  // ドライブにある音声。アップロードが終わるまでは無い。
  item?: DriveItem;
  upload?: {
    file: File;
    parentId: number | null;
    // 再試行でも同じ値を送る。保存の直後に応答を失っても、サーバーが保存済みのファイルを返せる。
    // サーバーは UUID 以外を無視するので、接頭辞を付けない。
    clientUploadId: string;
    status: "waiting" | "uploading" | "failed";
    percent: number;
    message?: string;
  };
};

const storageKey = (org: number, actor?: number) =>
  `batch-audio-sources:${org}:${actor}`;

const fromItem = (item: DriveItem): BatchSource => ({
  key: `item-${item.id}`,
  name: item.extension ? `${item.name}.${item.extension}` : item.name,
  size: item.file_size,
  item,
});

// 開始前に再読み込みしても選び直さずに済むよう、ドライブにある分だけをこのタブに残す。
function readSources(org: number, actor?: number) {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(storageKey(org, actor)) ?? "[]",
    ) as unknown;
    return z.array(driveItemSchema).parse(saved).map(fromItem);
  } catch {
    return [];
  }
}

type UploadTarget = {
  key: string;
  file: File;
  parentId: number | null;
  clientUploadId: string;
};

export function useBatchSources(
  org: number,
  actor: number | undefined,
  limits: { maxSources: number; maxBytes: number },
) {
  const client = useQueryClient();
  const toast = useToast();
  const policy = useOrganizationUploadPolicy(org);
  // 未取得の間は変換される可能性があるとみなし、元のサイズでは除外しない。変換後に改めて確かめる。
  const mayForceMp3Uploads = policy.data?.force_mp3_uploads ?? true;
  const { resolve: resolveForcedMp3, handleRejection: handleMp3Rejection } =
    useForcedMp3Policy(org);
  const [sources, setSources] = useState(() => readSources(org, actor));
  const uploads = useRef(new Map<string, AbortController>());
  // 追加や再試行のたびに分けると、その回数だけ同時に進むため、この画面のすべてのアップロードで1つの上限を使う。
  const [withUploadSlot] = useState(() =>
    createConcurrencyLimiter(UPLOAD_PARALLEL_LIMIT),
  );

  useEffect(() => {
    try {
      sessionStorage.setItem(
        storageKey(org, actor),
        JSON.stringify(sources.flatMap(({ item }) => (item ? [item] : []))),
      );
    } catch {
      /* 保存できない環境でも、この画面を開いている間は使える。 */
    }
  }, [org, actor, sources]);

  useEffect(() => {
    const running = uploads.current;
    return () => running.forEach((abort) => abort.abort());
  }, []);

  const uploading = sources.some(({ upload }) => upload && upload.status !== "failed");
  useEffect(() => {
    if (!uploading) return;
    const confirmLeave = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", confirmLeave);
    return () => window.removeEventListener("beforeunload", confirmLeave);
  }, [uploading]);

  const update = useCallback(
    (key: string, patch: Partial<NonNullable<BatchSource["upload"]>>) =>
      setSources((current) =>
        current.map((source) =>
          source.key === key && source.upload
            ? { ...source, upload: { ...source.upload, ...patch } }
            : source,
        ),
      ),
    [],
  );

  const runUploads = useCallback(
    async (targets: UploadTarget[]) => {
      for (const { key } of targets) {
        uploads.current.set(key, new AbortController());
        // 枠が空くまで「失敗」のままだと、再試行を重ねて押して二重に送れてしまう。
        update(key, { status: "waiting", percent: 0, message: undefined });
      }
      let stored = false;
      const uploadOne = async ({
        key,
        file,
        parentId,
        clientUploadId,
      }: UploadTarget) => {
        const abort = uploads.current.get(key);
        // 順番を待つ間に一覧から外された。
        if (!abort || abort.signal.aborted) return;
        update(key, { status: "uploading", percent: 0, message: undefined });
        try {
          if (isMp3EncodingTarget(file) && (await resolveForcedMp3())) {
            abort.signal.throwIfAborted();
            update(key, { message: "MP3に変換中" });
            file = await encodeUploadMp3(file, abort.signal, (percent) =>
              update(key, { percent }),
            );
            // 通信の失敗から再試行するとき、変換をやり直さない。
            update(key, { file, percent: 0, message: undefined });
          }
          if (file.size > limits.maxBytes)
            throw new Error(
              `音声は1ファイル${formatAudioBytes(limits.maxBytes)}までです。`,
            );
          abort.signal.throwIfAborted();
          const item = await uploadWithAutoRename({
            organizationId: org,
            file,
            name: file.name.replace(/\.[^.]+$/, ""),
            parentId,
            organizeAfterUpload: true,
            clientUploadId,
            signal: abort.signal,
            onProgress: ({ percent }) => update(key, { percent: percent ?? 0 }),
          });
          stored = true;
          setSources((current) =>
            current.map((source) =>
              source.key === key ? { ...fromItem(item), key } : source,
            ),
          );
        } catch (error) {
          if (abort.signal.aborted) return;
          handleMp3Rejection(error);
          update(key, {
            status: "failed",
            message:
              error instanceof Error ? error.message : "アップロードに失敗しました。",
          });
        } finally {
          uploads.current.delete(key);
        }
      };
      await Promise.all(
        targets.map((target) => withUploadSlot(() => uploadOne(target))),
      );
      if (stored) void client.invalidateQueries({ queryKey: driveKeys.all(org) });
    },
    [
      client,
      org,
      update,
      resolveForcedMp3,
      handleMp3Rejection,
      limits.maxBytes,
      withUploadSlot,
    ],
  );

  const accept = (count: number) => {
    if (sources.length + count <= limits.maxSources) return true;
    toast.show({
      tone: "info",
      message: `一度に処理できる音声は ${limits.maxSources} 件までです。`,
    });
    return false;
  };

  const addFiles = (files: File[], parentId: number | null) => {
    const usable = files.filter(
      (file) =>
        isSupportedAudioFile(file) &&
        (requiresMp3Encoding(file, mayForceMp3Uploads) || file.size <= limits.maxBytes),
    );
    if (usable.length < files.length)
      toast.show({
        tone: "info",
        message: `MP3・WAV・FLACで、1ファイル${formatAudioBytes(limits.maxBytes)}までの音声を選んでください。${files.length - usable.length}件を除きました。`,
      });
    if (!usable.length || !accept(usable.length)) return;
    const added = usable.map((file) => ({
      key: `upload-${crypto.randomUUID()}`,
      name: file.name,
      size: file.size,
      upload: {
        file,
        parentId,
        clientUploadId: crypto.randomUUID(),
        status: "waiting" as const,
        percent: 0,
      },
    }));
    setSources((current) => [...current, ...added]);
    void runUploads(added.map(({ key, upload }) => ({ key, ...upload })));
  };

  // keepOverLimit は、選び直す画面が残っていない呼び出し元のためのもの。上限を超えても捨てずに一覧に入れ、
  // 外す音声を利用者が選ぶまで開始を止める（開始の可否は BatchForm が判定する）。
  const addItems = (items: DriveItem[], { keepOverLimit = false } = {}) => {
    const chosen = new Set(sources.map(({ item }) => item?.id));
    const next = items.filter(({ id }) => !chosen.has(id));
    if (!next.length) return true;
    if (!keepOverLimit && !accept(next.length)) return false;
    setSources((current) => [...current, ...next.map(fromItem)]);
    return true;
  };

  const remove = (key: string) => {
    uploads.current.get(key)?.abort();
    uploads.current.delete(key);
    setSources((current) => current.filter((source) => source.key !== key));
  };

  const retry = (key: string) => {
    const upload = sources.find((source) => source.key === key)?.upload;
    if (upload) void runUploads([{ key, ...upload }]);
  };

  // 始めた音声・移した音声だけを反映する。通信の間に足された音声は触らない。
  const removeItems = (ids: number[]) =>
    setSources((current) =>
      current.filter(({ item }) => !item || !ids.includes(item.id)),
    );
  const setParent = (ids: number[], parentId: number | null) =>
    setSources((current) =>
      current.map((source) =>
        source.item && ids.includes(source.item.id)
          ? { ...source, item: { ...source.item, parent_id: parentId } }
          : source,
      ),
    );

  return {
    sources,
    uploading,
    addFiles,
    addItems,
    remove,
    retry,
    removeItems,
    setParent,
  };
}
