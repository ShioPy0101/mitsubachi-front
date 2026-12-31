import type { ReactNode } from "react";

// mitsubachi-lp の図（src/landing/figures.ts）と、波形・線・フォルダの描き方をそろえる。
// 1つの輪郭が1つの音声ファイル、1つの色が1つの素材を表す。名前や保存先が変わっても、素材の色は変えない。

/** LP の peaks.json から、声のまとまりごとに取り出した音の高さ。 */
const voices = [
  [0.32, 0.36, 0.61, 0.48, 0.36, 0.46, 0.72],
  [0.46, 0.85, 0.37, 0.32, 0.82, 0.67, 0.59],
  [0.64, 0.69, 0.42, 0.58, 0.3, 0.46, 0.62],
];
const materials = [0, 1, 2];

// 具体例の名前。図を縮めたり折り返したりせずに添えられる長さにする。
const recordingName = "録音.wav";
const materialNames = ["挨拶.wav", "予定.wav", "案内.wav"];
/** 内容に合わせて名前を変えた録音。 */
const recordingTitle = "朝会.wav";
const materialName = (k: number, named: boolean) =>
  named ? materialNames[k] : `00${k + 1}.wav`;

type Box = { x: number; y: number; w: number; h: number };

function Figure({
  width = 240,
  height = 72,
  children,
}: {
  width?: number;
  height?: number;
  children: ReactNode;
}) {
  return (
    <svg
      className="option-figure"
      viewBox={`0 0 ${width} ${height}`}
      // 幅の違う図も、同じ倍率で描く。
      style={{ maxWidth: (width * 280) / 240 }}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** 図の下に添える名前。x は中心。 */
function Name({ x, y = 73, children }: { x: number; y?: number; children: string }) {
  return (
    <text className="option-figure-note" x={x} y={y} textAnchor="middle">
      {children}
    </text>
  );
}

/** x は左端、y は中心。plain は、素材に分かれる前の音声に使う。from と to は、描く線の範囲。 */
function Wave({
  k,
  x,
  y,
  w,
  h,
  plain,
  from = 0,
  to = voices[k].length,
}: Box & { k: number; plain?: boolean; from?: number; to?: number }) {
  const step = w / voices[k].length;
  const width = step * 0.52;
  return (
    <g className={plain ? "option-figure-plain" : `option-figure-material-${k}`}>
      {voices[k].slice(from, to).map((peak, i) => (
        <rect
          key={i}
          x={x + (from + i) * step + (step - width) / 2}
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
  y = 14,
  plain,
  marked,
}: {
  x: number;
  y?: number;
  plain?: boolean;
  marked?: boolean;
}) {
  return (
    <>
      <File x={x} y={y} w={96} h={44} />
      {materials.map((k) => (
        <g key={k}>
          {marked && (
            <rect
              className={`option-figure-range option-figure-material-${k}`}
              x={x + 6 + k * 28.5}
              y={y + 10}
              width={27}
              height={28}
              rx={3}
            />
          )}
          <Wave k={k} x={x + 8 + k * 28.5} y={y + 24} w={23} h={26} plain={plain} />
        </g>
      ))}
    </>
  );
}

function Arrow({ x = 111, y = 36 }: { x?: number; y?: number }) {
  return <path className="option-figure-arrow" d={`M${x} ${y}h18m-6 -5l6 5l-6 5`} />;
}

/** フォルダの中の音声ファイル。複数の素材が入っていれば、波形をその順に素材の色で塗り分ける。 */
function FolderFile({ x, y, audio }: { x: number; y: number; audio: number[] }) {
  const boundary = 4;
  return (
    <>
      <File x={x} y={y} w={34} h={28} />
      {audio.map((k, i) => (
        <Wave
          key={k}
          k={k}
          x={x + 4}
          y={y + 16}
          w={26}
          h={18}
          from={i === 0 ? 0 : boundary}
          to={i < audio.length - 1 ? boundary : undefined}
        />
      ))}
    </>
  );
}

/** files は、中の音声ファイルごとの素材。split では、素材ごとのファイルに分けて重ねる。 */
function Folder({
  x,
  w,
  files,
  name,
  split,
}: {
  x: number;
  w: number;
  files: number[][];
  name: string;
  split?: boolean;
}) {
  const pitch = 48;
  const left = x + (w - pitch * files.length) / 2;
  return (
    <>
      <path className="option-figure-folder" d={`M${x} 62V10h16l5 6h${w - 21}v46z`} />
      {files.map((audio, i) => {
        const start = left + i * pitch;
        if (!split || audio.length === 1)
          return <FolderFile key={i} x={start + 7} y={25} audio={audio} />;
        // 後ろのファイルも、波形の色でどの素材か分かるだけずらす。
        const [front, back] = audio;
        return (
          <g key={i}>
            <FolderFile x={start + 11} y={21} audio={[back]} />
            <FolderFile x={start + 3} y={25} audio={[front]} />
          </g>
        );
      })}
      <Name x={x + w / 2} y={76}>
        {name}
      </Name>
    </>
  );
}

// 保存形式の2つの図は、分割した素材の名前が並ぶ幅にそろえる。
const outputFigure = { width: 285, height: 80 };

export function KeepFileFigure({ named }: { named: boolean }) {
  return (
    <Figure {...outputFigure}>
      <Recording x={26} plain />
      <Name x={74}>{recordingName}</Name>
      <Arrow x={133} />
      <Recording x={162} marked />
      <Name x={210}>{named ? recordingTitle : recordingName}</Name>
    </Figure>
  );
}

export function SplitFilesFigure({ named }: { named: boolean }) {
  return (
    <Figure {...outputFigure}>
      <Recording x={2} plain />
      <Name x={50}>{recordingName}</Name>
      <Arrow x={103} />
      {materials.map((k) => (
        <g key={k}>
          <File x={133 + k * 55} y={17} w={28} h={38} />
          <Wave k={k} x={136.5 + k * 55} y={39} w={21} h={24} />
          <Name x={147 + k * 55}>{materialName(k, named)}</Name>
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

/** 改名しても拡張子は変わらない。分割しないときは、録音そのものの名前が変わる。 */
export function RenameFigure({ split }: { split: boolean }) {
  if (!split)
    return (
      <Figure>
        <Recording x={4} y={4} />
        <Name x={52} y={64}>
          {recordingName}
        </Name>
        <Arrow y={26} />
        <Recording x={140} y={4} />
        <text className="option-figure-name" x={188} y={64} textAnchor="middle">
          {recordingTitle}
        </text>
      </Figure>
    );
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
        {materialName(0, false)}
      </text>
      <text className="option-figure-name" x={178} y={60} textAnchor="middle">
        {materialName(0, true)}
      </text>
    </Figure>
  );
}

// 保存先の3つの図は、処理前のフォルダと音声が同じで、保存先だけが違う。
// 6月の音声には素材が2つ、7月の音声には1つ入っている。素材の色は、保存先や保存形式が変わっても変えない。
// 区間の背景色は、分割せずに記録した区間だけを表すので、ここでは使わない。
const june = [0, 1];
const july = [2];

function PlacementFigure({ children }: { children: ReactNode }) {
  return (
    <Figure height={80}>
      <Folder x={2} w={46} files={[june]} name="6月" />
      <Folder x={56} w={46} files={[july]} name="7月" />
      <Arrow />
      {children}
    </Figure>
  );
}

export function SameFolderFigure({ split }: { split: boolean }) {
  return (
    <PlacementFigure>
      <Folder x={138} w={46} files={[june]} name="6月" split={split} />
      <Folder x={192} w={46} files={[july]} name="7月" split={split} />
    </PlacementFigure>
  );
}

export function OneFolderFigure({ split }: { split: boolean }) {
  return (
    <PlacementFigure>
      <Folder x={138} w={100} files={[june, july]} name="まとめ" split={split} />
    </PlacementFigure>
  );
}

/** 元のフォルダとは別の、内容に合う既存のフォルダに入る。 */
export function ContentFolderFigure({ split }: { split: boolean }) {
  return (
    <PlacementFigure>
      <Folder x={138} w={46} files={[june]} name="会議" split={split} />
      <Folder x={192} w={46} files={[july]} name="案内" split={split} />
    </PlacementFigure>
  );
}
