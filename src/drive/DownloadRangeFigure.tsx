import type { DownloadRange } from "./AudioDownloadDialog";

type FigureRange = Exclude<DownloadRange, "sentence">;

// 波形の棒の高さ（実際の音声ではなく模式図）。
const bars = [
  4, 6, 14, 20, 12, 18, 5, 3, 5, 16, 22, 18, 12, 4, 3, 6, 12, 20, 16, 22, 10, 5,
];
// 素材に当たる棒の範囲（両端を含む）。選択した素材の図では、最初と最後だけを取り出す。
const materials = [
  [2, 5],
  [9, 12],
  [16, 20],
];
const extracted: Record<FigureRange, number[][]> = {
  source: [[0, bars.length - 1]],
  all: materials,
  selected: [materials[0], materials[2]],
};
const step = 4;
const height = 28;

// ダウンロードに含まれる部分を、帯と色の濃さで示す模式図。範囲はカードの名称と説明でも伝える。
export function DownloadRangeFigure({ range }: { range: FigureRange }) {
  const parts = extracted[range];
  return (
    <svg
      className="audio-download-figure"
      viewBox={`0 0 ${bars.length * step} ${height}`}
      aria-hidden="true"
    >
      {parts.map(([first, last]) => (
        <rect
          key={first}
          className="audio-download-figure-part"
          x={first * step}
          width={(last - first + 1) * step}
          height={height}
          rx={2}
        />
      ))}
      {bars.map((bar, index) => (
        <rect
          key={index}
          data-included={parts.some(([first, last]) => index >= first && index <= last)}
          x={index * step + 1}
          y={(height - bar) / 2}
          width={2}
          height={bar}
          rx={1}
        />
      ))}
    </svg>
  );
}
