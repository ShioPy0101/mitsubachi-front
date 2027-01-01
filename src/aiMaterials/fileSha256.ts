import { sha256 } from "@noble/hashes/sha2.js";

// 元ファイル全体の SHA-256。サーバーは区間の結果を元ファイルの版と照合する。
export async function fileSha256(file: Blob, signal: AbortSignal) {
  const digest = sha256.create();
  const reader = file.stream().getReader();
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      digest.update(value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  return Array.from(digest.digest(), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}
