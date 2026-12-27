// 画面の検索条件（URL）から API の問い合わせを作る。

// ID は種類を選んで1つの欄に入れる。欄を種類の数だけ並べると、一覧の前に条件だけで画面が埋まるため。
export const idTypes = [
  { value: "audio_job_id", label: "音声ジョブID" },
  { value: "request_id", label: "リクエストID" },
  { value: "batch_id", label: "バッチID" },
  { value: "gateway_request_id", label: "GatewayリクエストID" },
  { value: "submission_id", label: "アップロードID" },
];

function dayStart(value: string, offset: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day + offset);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function tracingQuery(params: URLSearchParams, names: string[]) {
  const query = new URLSearchParams();
  for (const name of [...names, "page", "per_page"]) {
    const value = params.get(name)?.trim();
    if (value) query.set(name, value);
  }
  const id = params.get("id")?.trim();
  const type = params.get("id_type");
  if (id) {
    query.set(
      idTypes.some(({ value }) => value === type) ? type! : "audio_job_id",
      id.replace(/^#/, ""),
    );
  }
  // 日付は閲覧者の時間帯の1日として扱い、終わりの日を含める。
  const from = params.get("from");
  const to = params.get("to");
  if (from) query.set("from", dayStart(from, 0) ?? from);
  if (to) query.set("to", dayStart(to, 1) ?? to);
  if (!query.has("page")) query.set("page", "1");
  return `?${query}`;
}
