import { useQuery } from "@tanstack/react-query";
import { Folder, Music } from "lucide-react";
import { useState } from "react";

import type { DriveItem } from "../../api/schemas";
import { errorMessage } from "../../api/errors";
import { Button } from "../../components/Button";
import { ErrorState } from "../../components/ErrorState";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { driveKeys, fetchDriveItems } from "../../drive/api";
import { isAudioItem } from "../audioJobs";

export type FolderChoice = { id: number | null; name: string };
const root: FolderChoice = { id: null, name: "共有ドライブ" };

// ドライブのフォルダをたどって、音声（複数）か保存先のフォルダを選ぶ。
export function DrivePicker({
  organizationId,
  target,
  excludedIds = [],
  onPickItems,
  onPickFolder,
}: {
  organizationId: number;
  target: "audio" | "folder";
  excludedIds?: number[];
  onPickItems?: (items: DriveItem[]) => void;
  onPickFolder?: (folder: FolderChoice) => void;
}) {
  const [trail, setTrail] = useState<FolderChoice[]>([root]);
  const [picked, setPicked] = useState<DriveItem[]>([]);
  const folder = trail[trail.length - 1];
  const query = useQuery({
    queryKey: driveKeys.list(organizationId, folder.id),
    queryFn: () => fetchDriveItems(organizationId, folder.id),
  });
  const items = (query.data ?? []).filter((item) => !item.deleted_at);
  const folders = items.filter((item) => item.item_type === "directory");
  const audio = target === "audio" ? items.filter(isAudioItem) : [];
  const toggle = (item: DriveItem) =>
    setPicked((current) =>
      current.some(({ id }) => id === item.id)
        ? current.filter(({ id }) => id !== item.id)
        : [...current, { ...item, parent_id: folder.id }],
    );

  return (
    <div className="move-dialog">
      <nav className="move-breadcrumbs" aria-label="表示中のフォルダ">
        {trail.map((crumb, index) => (
          <span key={crumb.id ?? "root"}>
            {index > 0 ? <span aria-hidden="true">/</span> : null}
            <button
              type="button"
              disabled={index === trail.length - 1}
              aria-current={index === trail.length - 1 ? "page" : undefined}
              onClick={() => setTrail(trail.slice(0, index + 1))}
            >
              {crumb.name}
            </button>
          </span>
        ))}
      </nav>
      {query.isError ? (
        <ErrorState
          message={errorMessage(query.error)}
          onRetry={() => void query.refetch()}
        />
      ) : query.isPending ? (
        <LoadingIndicator label="ドライブを読み込んでいます" />
      ) : folders.length + audio.length === 0 ? (
        <p className="move-empty">
          {target === "audio"
            ? "このフォルダに音声とフォルダはありません。"
            : "このフォルダの中にフォルダはありません。"}
        </p>
      ) : (
        <ul className="move-candidate-list">
          {folders.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="move-candidate"
                aria-label={`${item.name}を開く`}
                onClick={() => setTrail([...trail, { id: item.id, name: item.name }])}
              >
                <Folder size={16} aria-hidden="true" />
                <span>{item.name}</span>
              </button>
            </li>
          ))}
          {audio.map((item) => {
            const excluded = excludedIds.includes(item.id);
            return (
              <li key={item.id}>
                <label className="move-candidate batch-picker-audio">
                  <input
                    type="checkbox"
                    disabled={excluded}
                    checked={excluded || picked.some(({ id }) => id === item.id)}
                    onChange={() => toggle(item)}
                  />
                  <Music size={16} aria-hidden="true" />
                  <span>
                    {item.name}
                    {item.extension ? `.${item.extension}` : ""}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <div className="settings-actions">
        {target === "audio" ? (
          <Button
            type="button"
            disabled={picked.length === 0}
            onClick={() => onPickItems?.(picked)}
          >
            {picked.length}件を追加
          </Button>
        ) : (
          <Button type="button" onClick={() => onPickFolder?.(folder)}>
            「{folder.name}」に保存する
          </Button>
        )}
      </div>
    </div>
  );
}
