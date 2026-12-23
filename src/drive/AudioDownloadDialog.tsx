import { useState } from "react";
import { formatAudioTime } from "../aiMaterials/audioWaveform";
import { Button } from "../components/Button";
import { Modal } from "../components/Modal";

type Range = { id: number; start_ms: number; end_ms: number };
export type DownloadRequest = { target: "materials" | "active" };

// 「ダウンロード」を押したときに開く設定。対象（チェックした素材・一覧で選んだ素材・文章）と前後の余白を選ぶ。
export function AudioDownloadDialog({
  open,
  chosen,
  total,
  before,
  after,
  paddingValid,
  onPaddingChange,
  active,
  autoVolume,
  exporting,
  error,
  onClose,
  onDownload,
}: {
  open: boolean;
  // チェックした素材。素材の一覧が無い（元音声の確認情報が無い）ときは undefined。
  chosen?: Range[];
  // 余白を含めた合計時間（表示用）。
  total: string;
  before: number;
  after: number;
  paddingValid: boolean;
  onPaddingChange: (before: number, after: number) => void;
  // 一覧で選んでいる素材・文章（ダウンロードできるものだけ）。
  active?: Range & { label: string };
  autoVolume: boolean;
  exporting: boolean;
  error: string;
  onClose: () => void;
  onDownload: (request: DownloadRequest) => void;
}) {
  const [picked, setPicked] = useState<"materials" | "active">();
  const canMaterials = !!chosen?.length;
  const target = picked ?? (canMaterials || !active ? "materials" : "active");
  const ready = target === "materials" ? canMaterials && paddingValid : !!active;

  return (
    <Modal open={open} title="ダウンロード" onClose={onClose}>
      {open && (
        <form
          className="form-stack audio-download-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            onDownload({ target });
          }}
        >
          <fieldset className="form-group">
            <legend>対象</legend>
            {chosen && (
              <label className="checkbox-field">
                <input
                  type="radio"
                  name="audio-download-target"
                  checked={target === "materials"}
                  disabled={!canMaterials}
                  onChange={() => setPicked("materials")}
                />
                <span>
                  チェックした素材（{chosen.length}件・合計 {total}）
                </span>
              </label>
            )}
            <label className="checkbox-field">
              <input
                type="radio"
                name="audio-download-target"
                checked={target === "active"}
                disabled={!active}
                onChange={() => setPicked("active")}
              />
              <span>
                一覧で選んだ素材・文章
                {active
                  ? `（${active.label}・${formatAudioTime(active.start_ms, 1)} – ${formatAudioTime(active.end_ms, 1)}）`
                  : "（一覧から素材か文章を選んでください）"}
              </span>
            </label>
          </fieldset>
          {target === "materials" && (
            <div className="audio-download-padding">
              <label className="field">
                前の余白（秒）
                <input
                  type="number"
                  min={0}
                  max={30}
                  step={0.1}
                  value={before}
                  onChange={(event) =>
                    onPaddingChange(event.currentTarget.valueAsNumber, after)
                  }
                />
              </label>
              <label className="field">
                後の余白（秒）
                <input
                  type="number"
                  min={0}
                  max={30}
                  step={0.1}
                  value={after}
                  onChange={(event) =>
                    onPaddingChange(before, event.currentTarget.valueAsNumber)
                  }
                />
              </label>
              <p className="field-hint">0〜30 秒の範囲で指定します。</p>
            </div>
          )}
          {autoVolume && (
            <p className="field-hint">再生中の「音量を自動調整」を反映します。</p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="modal-actions">
            <Button type="button" variant="ghost" onClick={onClose}>
              キャンセル
            </Button>
            <Button type="submit" loading={exporting} disabled={!ready}>
              ダウンロード
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
