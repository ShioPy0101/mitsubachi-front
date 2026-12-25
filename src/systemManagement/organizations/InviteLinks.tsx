import { useState } from "react";

import { Button } from "../../components/Button";
import { useToast } from "../../components/ToastProvider";
import { directInviteUrl, lpInviteUrl, lpPages } from "./inviteUrls";

// 招待コードを渡すための操作。組織への招待とテナント作成の予約で同じ URL を使う。
export function InviteLinks({ code }: { code: string }) {
  const toast = useToast();
  const [lpPath, setLpPath] = useState(lpPages[0].path);
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          void navigator.clipboard.writeText(code).then(() => {
            toast.show({ tone: "success", message: "招待コードをコピーしました。" });
          });
        }}
      >
        コピー
      </Button>
      <InviteUrlField label="直接登録用URL" url={directInviteUrl(code)} />
      <label className="field">
        <span>LP経由で開くページ</span>
        <select value={lpPath} onChange={(event) => setLpPath(event.target.value)}>
          {lpPages.map(({ path, name }) => (
            <option key={path} value={path}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <InviteUrlField label="LP経由URL" url={lpInviteUrl(code, lpPath)} />
    </>
  );
}

function InviteUrlField({ label, url }: { label: string; url: string }) {
  const toast = useToast();
  return (
    <>
      <label className="field">
        <span>{label}</span>
        <input type="url" readOnly value={url} />
      </label>
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          void navigator.clipboard.writeText(url).then(
            () =>
              toast.show({ tone: "success", message: `${label}をコピーしました。` }),
            () =>
              toast.show({
                tone: "danger",
                message: `${label}欄から手動でコピーしてください。`,
              }),
          );
        }}
      >
        {label}をコピー
      </Button>
    </>
  );
}
