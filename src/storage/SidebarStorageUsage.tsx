import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { z } from "zod";

import { apiRequest } from "../api/client";
import {
  formatStorage,
  formatStorageLimit,
  storageUsageKey,
  storageUsageSchema,
  type StorageUsage,
} from "./storageUnits";
import "./storageUsage.css";

const response = z.object({ data: storageUsageSchema });

export function SidebarStorageUsage({ organizationId }: { organizationId: number }) {
  const query = useQuery({
    queryKey: storageUsageKey(organizationId),
    queryFn: async ({ signal }) =>
      response.parse(
        await apiRequest(`/api/v1/organizations/${organizationId}/storage_usage`, {
          signal,
        }),
      ).data,
    // ほかのメンバーや AI 処理が増やした分も、画面に戻ったときに反映する。
    refetchOnWindowFocus: "always",
  });
  // 補助的な表示なので、読み込み中と失敗時（この API が無いサーバーを含む）は何も出さない。
  if (!query.data || query.data.storage_limit_bytes === null) return null;
  return <StorageMeter usage={query.data} limit={query.data.storage_limit_bytes} />;
}

function StorageMeter({ usage, limit }: { usage: StorageUsage; limit: number }) {
  const titleId = useId();
  const used = usage.storage_used_bytes;
  const trash = usage.storage_trash_bytes;
  // 上限を下げて使用量が超えたときも、内訳の比率を保ったまま枠に収める。
  const scale = Math.max(limit, used);
  const width = (bytes: number) => `${scale > 0 ? (bytes / scale) * 100 : 0}%`;
  const total = `${formatStorage(used)} / ${formatStorageLimit(limit)}`;
  return (
    <section className="sidebar-storage" aria-labelledby={titleId}>
      <h2 id={titleId}>ストレージ</h2>
      <p>
        {total} <span>使用中</span>
      </p>
      {/* 値は前後の文で読めるので、バーは読み上げない。 */}
      <div className="sidebar-storage-bar" aria-hidden="true">
        <span data-kind="files" style={{ width: width(used - trash) }} />
        <span data-kind="trash" style={{ width: width(trash) }} />
      </div>
      {trash > 0 && <p>うちゴミ箱：{formatStorage(trash)}</p>}
    </section>
  );
}
