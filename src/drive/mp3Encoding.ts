// FLAC は圧縮済みで、変換できないブラウザもあるため、そのまま保存する。
export function isMp3EncodingTarget(file: File) {
  return /\.wav$/i.test(file.name);
}

export function requiresMp3Encoding(file: File, enabled: boolean) {
  return enabled && isMp3EncodingTarget(file);
}

// 変換しない利用者の初期表示を重くしないよう、変換器は使うときにだけ読み込む。
export async function encodeUploadMp3(
  file: File,
  signal: AbortSignal,
  onProgress?: (percent: number) => void,
): Promise<File> {
  signal.throwIfAborted();
  const { encodeMp3 } = await import("./mp3Encoder");
  return encodeMp3(file, signal, onProgress);
}
