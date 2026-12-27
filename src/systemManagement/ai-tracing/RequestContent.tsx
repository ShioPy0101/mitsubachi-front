import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "../../components/Button";
import { useToast } from "../../components/ToastProvider";
import { QueryState } from "../components/AdminScaffold";
import {
  aiRequestDownloadUrl,
  fetchAiRequestContent,
  type AiRequestContent,
  type AiRequestDetail,
} from "./api";
import { dateTime, number } from "./format";
import { contentParts, missingReasons, textBasis, type ContentPart } from "./labels";
import { TextViewer } from "./TextViewer";

function pretty(value: string) {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function Repetition({ value }: { value: NonNullable<AiRequestContent["repetition"]> }) {
  if (value.repeated.length === 0) return null;
  return (
    <section className="ai-trace-callout" aria-label="同じ文の繰り返し">
      <strong>同じ文の繰り返しがあります</strong>
      <p className="board-muted">
        全{number(value.characters)}文字・{number(value.sentence_count)}
        文のうち、異なる文は
        {number(value.distinct_sentence_count)}
        種類です。回数と割合の計測で、原因を示すものではありません。
      </p>
      <ul>
        {value.repeated.map((item) => (
          <li key={item.text}>
            <strong>
              {number(item.count)}回・全文の{item.share_percent}%
            </strong>
            <span>{item.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Loaded({
  requestKey,
  part,
  value,
}: {
  requestKey: string;
  part: ContentPart;
  value: AiRequestContent;
}) {
  const toast = useToast();
  const [formatted, setFormatted] = useState(part !== "raw");
  const text = value.content ?? "";
  const shown = useMemo(
    () => (formatted && value.format === "json" ? pretty(text) : text),
    [formatted, text, value.format],
  );
  if (!value.available)
    return <Missing reason={value.reason} expiredAt={value.expired_at} />;

  const copy = async () => {
    try {
      // 整形して見ているときも、保存されている内容をそのまま渡す。
      await navigator.clipboard.writeText(text);
      toast.show({ tone: "success", message: "全文をコピーしました。" });
    } catch {
      toast.show({
        tone: "danger",
        message: "コピーできませんでした。ダウンロードを使ってください。",
      });
    }
  };
  return (
    <>
      <div className="ai-trace-viewer-tools">
        <Button type="button" variant="secondary" onClick={() => void copy()}>
          全文をコピー
        </Button>
        <a
          className="button button-secondary"
          href={aiRequestDownloadUrl(requestKey, part)}
        >
          {value.format === "json" ? "JSONをダウンロード" : "テキストをダウンロード"}
        </a>
        {part === "raw" && value.format === "json" && (
          <label className="ai-trace-check">
            <input
              type="checkbox"
              checked={formatted}
              onChange={(event) => setFormatted(event.target.checked)}
            />
            読みやすく整形する
          </label>
        )}
        <span className="board-muted">{number(text.length)}文字</span>
      </div>
      {value.basis && <p className="board-muted">{textBasis[value.basis]}</p>}
      {value.repetition && <Repetition value={value.repetition} />}
      {text ? (
        <TextViewer key={String(formatted)} text={shown} label={contentParts[part]} />
      ) : (
        <p className="board-muted">内容は空でした（発話が検出されていません）。</p>
      )}
    </>
  );
}

function Missing({
  reason,
  expiredAt,
}: {
  reason?: string | null;
  expiredAt?: string | null;
}) {
  return (
    <p className="ai-trace-missing">
      {(reason && missingReasons[reason]) ?? "未保存です。"}
      {expiredAt && `（消去 ${dateTime(expiredAt)}）`}
    </p>
  );
}

// 段階ごとの本文。開いた段階だけを読み、読んだことは操作履歴に残る。
export function RequestContent({ request }: { request: AiRequestDetail }) {
  const [part, setPart] = useState<ContentPart | null>(null);
  const availability = part && request.content[part];
  const query = useQuery({
    queryKey: ["system-admin", "ai-request-content", request.key, part],
    queryFn: ({ signal }) => fetchAiRequestContent(request.key, part!, signal),
    enabled: !!availability?.available,
    // 数MBの本文を、画面を離れた後まで持たない。勝手に読み直して閲覧の記録を増やさない。
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  return (
    <section className="board-section" aria-labelledby="request-content">
      <div className="board-section-header">
        <h3 id="request-content">送信内容と応答</h3>
        <span className="board-muted">
          開いた内容だけを読み込みます。閲覧とダウンロードは操作履歴に残ります。
        </span>
      </div>
      <div className="ai-trace-parts" role="group" aria-label="表示する内容">
        {(Object.keys(contentParts) as ContentPart[]).map((key) => (
          <Button
            key={key}
            type="button"
            variant={part === key ? "secondary" : "ghost"}
            aria-pressed={part === key}
            onClick={() => setPart(key)}
          >
            {contentParts[key]}
            {!request.content[key].available && "（なし）"}
          </Button>
        ))}
      </div>
      {part && availability && !availability.available && (
        <Missing reason={availability.reason} expiredAt={availability.expired_at} />
      )}
      {part && availability?.available && availability.expires_at && (
        <p className="board-muted">
          保存期限 {dateTime(availability.expires_at)}。以後は本文だけを消去します。
        </p>
      )}
      {part && availability?.available && (
        <QueryState query={query}>
          {(value) => (
            <Loaded key={part} requestKey={request.key} part={part} value={value} />
          )}
        </QueryState>
      )}
    </section>
  );
}
