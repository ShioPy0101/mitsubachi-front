import type { ReactNode } from "react";

// mitsubachi-lp の図（src/landing/figures.ts）と、波形・線・フォルダの描き方をそろえる。
// 1つの輪郭が1つの音声ファイル、1つの色が1つの素材を表す。

/** LP の peaks.json から、声のまとまりごとに取り出した音の高さ。 */
const voices = [
  [0.32, 0.36, 0.61, 0.48, 0.36, 0.46, 0.72],
  [0.46, 0.85, 0.37, 0.32, 0.82, 0.67, 0.59],
  [0.64, 0.69, 0.42, 0.58, 0.3, 0.46, 0.62],
];
const materials = [0, 1, 2];

type Box = { x: number; y: number; w: number; h: number };

function Figure({ children }: { children: ReactNode }) {
  return (
    <svg className="option-figure" viewBox="0 0 240 72" aria-hidden="true">
      {children}
    </svg>
  );
}

/** x は左端、y は中心。plain は、素材に分かれる前の音声に使う。 */
function Wave({ k, x, y, w, h, plain }: Box & { k: number; plain?: boolean }) {
  const step = w / voices[k].length;
  const width = step * 0.52;
  return (
    <g className={plain ? "option-figure-plain" : `option-figure-material-${k}`}>
      {voices[k].map((peak, i) => (
        <rect
          key={i}
          x={x + i * step + (step - width) / 2}
          y={y - (peak * h) / 2}
          width={width}
          height={peak * h}
          rx={width / 2}
        />
      ))}
    </g>
  );
}

function File({ x, y, w, h }: Box) {
  return (
    <path
      className="option-figure-file"
      d={`M${x} ${y}h${w - 8}l8 8v${h - 8}h${-w}z`}
    />
  );
}

/** 3つの素材が続けて入っている、1つの音声ファイル。 */
function Recording({
  x,
  plain,
  marked,
}: {
  x: number;
  plain?: boolean;
  marked?: boolean;
}) {
  return (
    <>
      <File x={x} y={14} w={96} h={44} />
      {materials.map((k) => (
        <g key={k}>
          {marked && (
            <rect
              className={`option-figure-range option-figure-material-${k}`}
              x={x + 6 + k * 28.5}
              y={24}
              width={27}
              height={28}
              rx={3}
            />
          )}
          <Wave k={k} x={x + 8 + k * 28.5} y={38} w={23} h={26} plain={plain} />
        </g>
      ))}
    </>
  );
}

function Arrow({ y = 36 }: { y?: number }) {
  return <path className="option-figure-arrow" d={`M111 ${y}h18m-6 -5l6 5l-6 5`} />;
}

function Folder({ x, w, audio }: { x: number; w: number; audio: number[] }) {
  const pitch = 48;
  const left = x + (w - pitch * audio.length) / 2;
  return (
    <>
      <path className="option-figure-folder" d={`M${x} 62V10h16l5 6h${w - 21}v46z`} />
      {audio.map((k, i) => (
        <g key={k}>
          <File x={left + i * pitch + 7} y={25} w={34} h={28} />
          <Wave k={k} x={left + i * pitch + 11} y={41} w={26} h={18} />
        </g>
      ))}
    </>
  );
}

export function KeepFileFigure() {
  return (
    <Figure>
      <Recording x={4} plain />
      <Arrow />
      <Recording x={140} marked />
    </Figure>
  );
}

export function SplitFilesFigure() {
  return (
    <Figure>
      <Recording x={4} plain />
      <Arrow />
      {materials.map((k) => (
        <g key={k}>
          <File x={138 + k * 35} y={17} w={28} h={38} />
          <Wave k={k} x={141.5 + k * 35} y={39} w={21} h={24} />
        </g>
      ))}
    </Figure>
  );
}

export function TranscribeFigure() {
  return (
    <Figure>
      <Recording x={4} />
      <Arrow />
      {[
        ["0:04", "始めましょう"],
        ["2:18", "予定の確認"],
        ["5:00", "道順の説明"],
      ].map(([time, said], i) => (
        <g key={time}>
          <text className="option-figure-note" x={136} y={18 + i * 22}>
            {time}
          </text>
          <text x={167} y={18 + i * 22}>
            {said}
          </text>
        </g>
      ))}
    </Figure>
  );
}

/** 改名しても拡張子は変わらない。 */
export function RenameFigure() {
  return (
    <Figure>
      {[52, 178].map((center) => (
        <g key={center}>
          <File x={center - 24} y={6} w={48} h={34} />
          <Wave k={0} x={center - 18} y={25} w={36} h={24} />
        </g>
      ))}
      <Arrow y={24} />
      <text className="option-figure-note" x={52} y={60} textAnchor="middle">
        REC_0001.wav
      </text>
      <text className="option-figure-name" x={178} y={60} textAnchor="middle">
        始まりの挨拶.wav
      </text>
    </Figure>
  );
}

export function SameFolderFigure() {
  return (
    <Figure>
      {[2, 138].map((x) => (
        <g key={x}>
          <Folder x={x} w={46} audio={[0]} />
          <Folder x={x + 54} w={46} audio={[2]} />
        </g>
      ))}
      <Arrow />
    </Figure>
  );
}

export function OneFolderFigure() {
  return (
    <Figure>
      <Folder x={2} w={46} audio={[0]} />
      <Folder x={56} w={46} audio={[2]} />
      <Arrow />
      <Folder x={138} w={100} audio={[0, 2]} />
    </Figure>
  );
}
