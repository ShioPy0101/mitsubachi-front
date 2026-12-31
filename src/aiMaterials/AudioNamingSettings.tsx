import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import { errorMessage } from "../api/errors";
import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import { useToast } from "../components/ToastProvider";
import { invalidateAudioPreferences, saveNamingExamples } from "./audioPreferences";

// サーバー（AiMaterials::NamingExamples）と同じ上限。
const maximumRows = 20;
const maximumLength = 50;
const placeholders = ["例：駅名_放送種別", "例：東京駅_発車放送"];

type Row = { key: number; value: string };
const toRows = (examples: string[]): Row[] =>
  (examples.length ? examples : [""]).map((value, key) => ({ key, value }));
const filled = (rows: Row[]) => rows.map(({ value }) => value.trim()).filter(Boolean);
const unusedKey = (rows: Row[]) => Math.max(...rows.map(({ key }) => key)) + 1;
const same = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);

// AI が素材に付ける名前の、希望する形式や具体例。組織のすべての AI 素材整理で使う。
export function AudioNamingSettings({
  organizationId,
  examples,
}: {
  organizationId: number;
  examples: string[];
}) {
  const client = useQueryClient();
  const toast = useToast();
  const [rows, setRows] = useState(() => toRows(examples));
  // 編集したかどうかを比べる、最後に取得または保存した内容。
  const [base, setBase] = useState(examples);
  const [received, setReceived] = useState(examples);
  // 追加した行だけにフォーカスを移す。
  const [added, setAdded] = useState<number>();
  const changed = !same(filled(rows), base);
  const reset = (next: string[]) => {
    setRows(toRows(next));
    setBase(next);
    setAdded(undefined);
  };
  // 設定はウィンドウに戻るたびに取り直す。ほかの管理者の変更は、編集していないときだけ欄に反映し、入力中の内容は消さない。
  if (!same(received, examples)) {
    setReceived(examples);
    if (changed) setBase(examples);
    else reset(examples);
  }
  const save = useMutation({
    mutationFn: () => saveNamingExamples(organizationId, filled(rows)),
    onSuccess: (saved) => {
      reset(saved);
      toast.show({ tone: "success", message: "素材の命名を保存しました。" });
      return invalidateAudioPreferences(client, organizationId);
    },
  });
  return (
    <section className="batch-naming" aria-labelledby="audio-naming-title">
      <h2 id="audio-naming-title">素材の命名</h2>
      <div>
        <p>どのような名前で素材を保存したいですか？</p>
        <p className="field-hint">希望する名前の形式や具体例を入力してください。</p>
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (changed) save.mutate();
        }}
      >
        <ul>
          {rows.map(({ key, value }, index) => (
            <li key={key} className="field">
              <input
                type="text"
                aria-label={`希望する名前 ${index + 1}`}
                placeholder={placeholders[index % placeholders.length]}
                maxLength={maximumLength}
                autoFocus={key === added}
                value={value}
                disabled={save.isPending}
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  setRows((current) =>
                    current.map((row) =>
                      row.key === key ? { ...row, value: next } : row,
                    ),
                  );
                }}
              />
              <IconButton
                label={`希望する名前 ${index + 1} を削除`}
                disabled={save.isPending || (rows.length === 1 && !value)}
                onClick={() =>
                  setRows((current) => {
                    const rest = current.filter((row) => row.key !== key);
                    // 最後の1行は、入力欄を残して空にする。
                    return rest.length
                      ? rest
                      : [{ key: unusedKey(current), value: "" }];
                  })
                }
              >
                <X size={16} aria-hidden="true" />
              </IconButton>
            </li>
          ))}
        </ul>
        {save.isError && <p role="alert">{errorMessage(save.error)}</p>}
        <div className="action-row">
          <Button
            type="button"
            variant="ghost"
            disabled={save.isPending || rows.length >= maximumRows}
            onClick={() => {
              const key = unusedKey(rows);
              setAdded(key);
              setRows([...rows, { key, value: "" }]);
            }}
          >
            <Plus size={16} aria-hidden="true" />
            追加
          </Button>
          <Button type="submit" loading={save.isPending} disabled={!changed}>
            保存
          </Button>
        </div>
      </form>
    </section>
  );
}
