// FLAC は圧縮済みで、変換できないブラウザもあるため、そのまま保存する。
export function isMp3EncodingTarget(file: File) {
  return /\.wav$/i.test(file.name);
}

export function requiresMp3Encoding(file: File, enabled: boolean) {
  return enabled && isMp3EncodingTarget(file);
}

// 利用者にそのまま見せるエラー。元の例外は英語や内部の説明なので、cause にだけ残す。
export class Mp3EncodingError extends Error {
  name = "Mp3EncodingError";
}

export const mp3EncodingFailedMessage = "MP3への変換に失敗しました。";

// 変換しない利用者の初期表示を重くしないよう、変換器は使うときにだけ読み込む。
export async function encodeUploadMp3(
  file: File,
  signal: AbortSignal,
  onProgress?: (percent: number) => void,
): Promise<File> {
  signal.throwIfAborted();
  const { encodeMp3 } = await import("./mp3Encoder").catch((cause: unknown) => {
    throw new Mp3EncodingError(mp3EncodingFailedMessage, { cause });
  });
  return encodeMp3(file, signal, onProgress);
}
