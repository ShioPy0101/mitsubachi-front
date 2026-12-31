// 切り出す区間の前後に足す長さ（秒）。
export type DownloadPadding = { before: number; after: number };

export const downloadPaddingValid = ({ before, after }: DownloadPadding) =>
  [before, after].every(
    (seconds) => Number.isFinite(seconds) && seconds >= 0 && seconds <= 30,
  );
