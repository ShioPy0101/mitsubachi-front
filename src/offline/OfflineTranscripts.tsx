import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { formatAudioTime } from "../aiMaterials/audioWaveform";
import { TranscriptSentences } from "../aiMaterials/TranscriptSentences";
import { formatDateTime } from "../components/auditFormat";
import { Button } from "../components/Button";
import "../aiMaterials/audioOrganizing.css";
import { OFFLINE_DAYS, readableTranscripts } from "./offlineTranscripts";
import { keyOf, readContent, type OfflineEntry } from "./store";

// 通信できないときに使うので、通信の状態を待たずに端末から読む。
const local = { networkMode: "always", retry: false, gcTime: 0 } as const;

export function useReadableTranscripts(enabled = true) {
  return useQuery({
    ...local,
    queryKey: ["offline-transcripts"],
    queryFn: readableTranscripts,
    enabled,
  }).data;
}

/** 端末に保存した文字起こしを読む。編集や再生など、通信の要る操作は出さない。 */
export function OfflineTranscripts() {
  const organizations = useReadableTranscripts();
  const [opened, setOpened] = useState<OfflineEntry>();
  if (!organizations?.length) return null;
  if (opened)
    return (
      <OfflineTranscriptDetail entry={opened} onBack={() => setOpened(undefined)} />
    );
  return (
    <section className="offline-transcripts" aria-labelledby="offline-title">
      <h2 id="offline-title">保存済みの文字起こし</h2>
      {organizations.map((organization) => (
        <section key={organization.organizationId}>
          <h3>{organization.name}</h3>
          <p className="field-hint">
            {formatDateTime(
              new Date(
                organization.checkedAt + OFFLINE_DAYS * 86_400_000,
              ).toISOString(),
            )}
            まで読めます。通信すると延長します。
          </p>
          <ul>
            {organization.entries.map((entry) => (
              <li key={entry.itemId}>
                <Button type="button" variant="ghost" onClick={() => setOpened(entry)}>
                  {entry.name}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

function OfflineTranscriptDetail({
  entry,
  onBack,
}: {
  entry: OfflineEntry;
  onBack: () => void;
}) {
  const { data: content, isPending } = useQuery({
    ...local,
    queryKey: ["offline-transcript", ...keyOf(entry)],
    queryFn: async () => (await readContent(keyOf(entry))) ?? null,
  });
  return (
    <section className="offline-transcripts" aria-labelledby="offline-title">
      <Button type="button" variant="secondary" onClick={onBack}>
        一覧へ戻る
      </Button>
      <h2 id="offline-title">{entry.name}</h2>
      {content ? (
        <>
          {content.summary && (
            <>
              <h3>サマリー</h3>
              <p>{content.summary}</p>
            </>
          )}
          {content.materials.length > 0 && (
            <>
              <h3>素材</h3>
              <ul className="audio-transcript-sentences">
                {content.materials.map((material, index) => (
                  <li key={index} className="audio-analysis-sentence">
                    <span className="audio-transcript-time">
                      {formatAudioTime(material.start_ms, 1)} –{" "}
                      {formatAudioTime(material.end_ms, 1)}
                    </span>
                    {material.title && <strong>{material.title}</strong>}
                    {material.summary && <span>{material.summary}</span>}
                    {material.text && <span>{material.text}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {content.sentences.length > 0 && (
            <>
              <h3>文字起こし</h3>
              <TranscriptSentences sentences={content.sentences} />
            </>
          )}
        </>
      ) : isPending ? null : (
        <p>保存した内容を読み込めませんでした。</p>
      )}
    </section>
  );
}
