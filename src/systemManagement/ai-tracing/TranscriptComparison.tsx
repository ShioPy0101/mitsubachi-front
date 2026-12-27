import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../../components/Button";
import { Pagination } from "../../components/Pagination";
import { QueryState } from "../components/AdminScaffold";
import { fetchAiJobTranscripts, type AiJobTranscripts } from "./api";
import { number, position } from "./format";

type Material = AiJobTranscripts["data"][number];

function Step({
  title,
  text,
  previous,
  missing,
}: {
  title: string;
  text?: string | null;
  previous?: string | null;
  missing?: boolean | null;
}) {
  return (
    <div className="ai-trace-step">
      <h5>{title}</h5>
      {text == null ? (
        <p className="board-muted">記録がありません</p>
      ) : text === "" ? (
        <p className="board-muted">
          {missing
            ? "文字起こしがありません（無音ではありません）"
            : "発話なし（空の結果）"}
        </p>
      ) : previous === text ? (
        <p className="board-muted">前の段階と同じです</p>
      ) : (
        <p>{text}</p>
      )}
    </div>
  );
}

function MaterialComparison({ material }: { material: Material }) {
  const delivered = material.delivered.map(({ text }) => text).join("");
  return (
    <article className="ai-trace-material">
      <h4>
        素材 {material.position}{" "}
        <span className="board-muted">
          {position(material.start_ms)} – {position(material.end_ms)}
        </span>
      </h4>
      {material.transcript_missing && (
        <p className="ai-trace-missing">
          この素材には、提供元の応答の異常で文字起こしがない音声があります。
        </p>
      )}
      <Step
        title="割り当てられた文字起こし"
        text={material.assigned}
        missing={material.transcript_missing}
      />
      <Step
        title="文章補正の後"
        text={material.text_model}
        previous={material.assigned}
      />
      <Step
        title="固有名詞補正を含む最終の補正"
        text={material.corrected}
        previous={material.text_model ?? material.assigned}
      />
      {material.changes.length > 0 && (
        <div className="ai-trace-step">
          <h5>補正で変わった箇所（{material.changes.length}件）</h5>
          <ul className="ai-trace-changes">
            {material.changes.map((change, index) => (
              <li key={index}>
                <span className="ai-trace-tabular">{position(change.start_ms)}</span>
                <del>{change.before}</del>
                <span aria-hidden="true">→</span>
                <ins>{change.after}</ins>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Step
        title={`利用者に表示している文章${material.delivered.some(({ edited }) => edited) ? "（人が編集した文を含む）" : ""}`}
        text={material.delivered.length ? delivered : null}
        previous={material.corrected}
      />
    </article>
  );
}

function Unassigned({ value }: { value: AiJobTranscripts["unassigned"] }) {
  if (value.word_count === 0 && value.unplaced_count === 0)
    return (
      <p className="board-muted">素材へ割り当てられなかった認識結果はありません。</p>
    );
  return (
    <details>
      <summary>
        素材へ割り当てられなかった認識結果（
        {number(value.word_count + value.unplaced_count)}語）
      </summary>
      {value.words.length > 0 && (
        <ul className="ai-trace-words">
          {value.words.map((word, index) => (
            <li key={index}>
              <span className="ai-trace-tabular">
                {position(word.bound_start_ms)} – {position(word.bound_end_ms)} の間
              </span>{" "}
              {word.text}
            </li>
          ))}
        </ul>
      )}
      {value.unplaced.length > 0 && (
        <>
          <p className="board-muted">
            まとめて送ったため、どの録音の語か決められなかったもの
          </p>
          <ul className="ai-trace-words">
            {value.unplaced.map((word, index) => (
              <li key={index}>
                <Link to={`/system-admin/ai-requests/${word.request_key}`}>
                  {word.request_key}
                </Link>{" "}
                {word.text}
              </li>
            ))}
          </ul>
        </>
      )}
      {(value.word_count > value.limit || value.unplaced_count > value.limit) && (
        <p className="board-muted">
          それぞれ先頭の{number(value.limit)}語を表示しています。
        </p>
      )}
    </details>
  );
}

// 本文は、開いたときだけ読む。読むたびに操作履歴に残るため、画面を開いただけでは読まない。
export function TranscriptComparison({ jobId }: { jobId: number }) {
  const [page, setPage] = useState<number | null>(null);
  const query = useQuery({
    queryKey: ["system-admin", "ai-job-transcripts", jobId, page],
    queryFn: ({ signal }) => fetchAiJobTranscripts(jobId, page!, signal),
    enabled: page !== null,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  return (
    <section className="board-section" aria-labelledby="job-transcripts">
      <div className="board-section-header">
        <h3 id="job-transcripts">文字起こしの比較</h3>
        <span className="board-muted">
          提供元が返した内容とGatewayの抽出結果は、各リクエストの詳細にあります。閲覧は操作履歴に残ります。
        </span>
      </div>
      {page === null ? (
        <div>
          <Button type="button" variant="secondary" onClick={() => setPage(1)}>
            文字起こしを表示
          </Button>
        </div>
      ) : (
        <QueryState query={query}>
          {(value) => (
            <>
              <Unassigned value={value.unassigned} />
              {value.data.length === 0 && (
                <p className="board-muted">素材がありません。</p>
              )}
              {value.data.map((material) => (
                <MaterialComparison key={material.id} material={material} />
              ))}
              {value.meta.total_pages > 1 && (
                <Pagination meta={value.meta} onPageChange={setPage} />
              )}
            </>
          )}
        </QueryState>
      )}
    </section>
  );
}
