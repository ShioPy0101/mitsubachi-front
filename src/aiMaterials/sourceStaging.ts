import { apiFetch } from "../api/client";

export type StagedFile = { file: File; remove: () => void };

// 既存の Drive 素材を端末の非公開一時領域（OPFS）に保存する。大きな元音声もメモリに載せずに
// 読めるようにするため。進行が90秒止まったら stalled() の例外で中断する。使い終わったら remove() で消す。
export async function stageDriveItem(
  organizationId: number,
  itemId: number,
  signal: AbortSignal,
  maxBytes: number,
  tooLarge: string,
  stalled: () => Error,
  onProgress?: (message: string) => void,
): Promise<StagedFile> {
  if (!navigator.storage?.getDirectory) {
    throw new Error("このブラウザでは既存素材の一時保存を利用できません。");
  }

  onProgress?.("音声を端末に一時保存しています。");
  const download = new AbortController();
  const transferSignal = AbortSignal.any([signal, download.signal]);
  let watchdog: ReturnType<typeof setTimeout>;
  const markReceived = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => download.abort(stalled()), 90_000);
  };
  let cancelTransfer: () => void = () => {};
  const canceled = new Promise<never>((_, reject) => {
    cancelTransfer = () => {
      const reason: unknown = transferSignal.reason;
      reject(
        reason instanceof Error ? reason : new DOMException("Canceled", "AbortError"),
      );
    };
    if (transferSignal.aborted) cancelTransfer();
    else transferSignal.addEventListener("abort", cancelTransfer, { once: true });
  });
  const prepare = async () => {
    transferSignal.throwIfAborted();
    const root = await navigator.storage.getDirectory();
    transferSignal.throwIfAborted();
    const temporaryName = `mitsubachi-source-${crypto.randomUUID()}`;
    const remove = () => {
      void root.removeEntry(temporaryName).catch(() => undefined);
    };
    try {
      const handle = await root.getFileHandle(temporaryName, { create: true });
      transferSignal.throwIfAborted();
      const response = await apiFetch(
        `/api/v1/organizations/${organizationId}/drive_items/${itemId}/stream`,
        { signal: transferSignal, cache: "no-store" },
      );
      if (!response.ok || !response.body)
        throw new Error("素材を取得できませんでした。");
      let size = 0;
      await response.body
        .pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk, controller) {
              size += chunk.byteLength;
              if (size > maxBytes) throw new Error(tooLarge);
              if (!transferSignal.aborted) markReceived();
              controller.enqueue(chunk);
            },
          }),
        )
        .pipeTo(await handle.createWritable(), { signal: transferSignal });
      const file = await handle.getFile();
      transferSignal.throwIfAborted();
      return { file, remove };
    } catch (error) {
      remove();
      throw error;
    }
  };
  markReceived();
  return await Promise.race([canceled, prepare()]).finally(() => {
    clearTimeout(watchdog);
    transferSignal.removeEventListener("abort", cancelTransfer);
  });
}
