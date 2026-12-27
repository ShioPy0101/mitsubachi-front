export function dateTime(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function number(value?: number | null) {
  return value == null ? "—" : value.toLocaleString("ja-JP");
}

// 所要時間や音声の長さ。1分未満は小数まで、それ以上は時分秒で出す。
export function duration(ms?: number | null) {
  if (ms == null) return "—";
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}秒`;
  const total = Math.round(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return `${hours ? `${hours}時間` : ""}${minutes}分${total % 60}秒`;
}

// 音声の中の位置（1:02:03.4）。
export function position(ms: number) {
  const total = Math.floor(ms / 1000);
  const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  const [hours, minutes, seconds] = parts.map((value) =>
    String(value).padStart(2, "0"),
  );
  return `${parts[0] ? `${hours}:` : ""}${minutes}:${seconds}.${Math.floor((ms % 1000) / 100)}`;
}

export function bytes(value?: number | null) {
  if (value == null) return "—";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}
