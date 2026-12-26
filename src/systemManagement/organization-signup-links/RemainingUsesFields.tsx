import { useState } from "react";

import { maximumUses } from "./api";

// 発行と変更で共通の入力。無制限を空欄で表すと入力漏れと区別できないので、選んでもらう。
export function RemainingUsesFields({
  defaultValue,
  minimum,
}: {
  defaultValue: number | null;
  minimum: number;
}) {
  const [unlimited, setUnlimited] = useState(defaultValue === null);
  return (
    <>
      <label className="field">
        <span>残り利用可能回数</span>
        <input
          type="number"
          name="remaining_uses"
          min={minimum}
          max={maximumUses}
          step={1}
          required
          disabled={unlimited}
          defaultValue={defaultValue ?? ""}
        />
        <small className="field-hint">
          組織の作成が完了するたびに1回減ります。残り0回になると、新しい登録を受け付けません。
        </small>
      </label>
      <label className="checkbox-field">
        <input
          type="checkbox"
          name="unlimited"
          checked={unlimited}
          onChange={(event) => setUnlimited(event.target.checked)}
        />
        <span>回数を制限しない</span>
      </label>
    </>
  );
}

export function remainingUsesInput(form: HTMLFormElement): number | null {
  const data = new FormData(form);
  return data.has("unlimited") ? null : Number(data.get("remaining_uses"));
}
