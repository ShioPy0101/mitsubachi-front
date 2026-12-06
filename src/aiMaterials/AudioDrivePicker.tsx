import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { DriveItem } from "../api/schemas";
import { Button } from "../components/Button";
import { fetchDriveItems } from "../drive/api";
import { isAudioItem } from "./audioJobs";

export type Folder = { id: number | null; name: string };
const root: Folder = { id: null, name: "共有ドライブ" };

export function AudioDrivePicker({
  organizationId,
  disabled,
  onFolder,
  onItems,
}: {
  organizationId: number;
  disabled: boolean;
  onFolder?: (folder: Folder) => void;
  onItems?: (items: DriveItem[]) => void;
}) {
  const [folders, setFolders] = useState([root]);
  const [checked, setChecked] = useState<number[]>([]);
  const here = folders[folders.length - 1];
  const listing = useQuery({
    queryKey: ["ai-audio-picker", organizationId, here.id],
    queryFn: () => fetchDriveItems(organizationId, here.id),
  });
  const items = listing.data ?? [];
  const audio = items.filter(isAudioItem);
  const directories = items.filter((item) => item.item_type === "directory");
  return (
    <fieldset disabled={disabled} className="ai-drive-picker">
      <legend>{onItems ? "既存の素材から選択" : "保存先を選択"}</legend>
      <p>{folders.map(({ name }) => name).join(" / ")}</p>
      {folders.length > 1 ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setFolders(folders.slice(0, -1));
            setChecked([]);
          }}
        >
          親フォルダへ
        </Button>
      ) : null}
      <label className="field">
        <span>子フォルダへ移動</span>
        <select
          value=""
          disabled={listing.isPending}
          onChange={(event) => {
            const next = directories.find(
              (item) => String(item.id) === event.target.value,
            );
            if (next) {
              setFolders([...folders, next]);
              setChecked([]);
            }
          }}
        >
          <option value="">フォルダを選択</option>
          {directories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      {listing.isError ? (
        <p role="alert">ファイル一覧を読み込めませんでした。</p>
      ) : null}
      {onItems ? (
        <>
          {audio.map((item) => (
            <label key={item.id} className="ai-drive-picker-item">
              <input
                type="checkbox"
                checked={checked.includes(item.id)}
                onChange={(event) => {
                  setChecked(
                    event.target.checked
                      ? [...checked, item.id]
                      : checked.filter((id) => id !== item.id),
                  );
                }}
              />
              {item.name}
            </label>
          ))}
          {listing.isSuccess && audio.length === 0 ? (
            <p>このフォルダに対象の音声はありません。</p>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            disabled={checked.length === 0}
            onClick={() => {
              onItems(audio.filter((item) => checked.includes(item.id)));
              setChecked([]);
            }}
          >
            選んだ音声を追加
          </Button>
        </>
      ) : null}
      {onFolder ? (
        <Button type="button" variant="secondary" onClick={() => onFolder(here)}>
          このフォルダを保存先にする
        </Button>
      ) : null}
    </fieldset>
  );
}
