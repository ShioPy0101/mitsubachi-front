import type { ReactNode } from "react";

// mitsubachi-lp の図（src/landing/figures.ts）と、波形・線・フォルダの描き方をそろえる。
// 1つの輪郭が1つの音声ファイル、1つの色が1つの素材を表す。
// 処理の結果をひと目で伝えるための図なので、フォルダの中身の一覧や名前の重複などの細部は描かない。

/** LP の peaks.json から、声のまとまりごとに取り出した音の高さ。 */
const voices = [
  [0.32, 0.36, 0.61, 0.48, 0.36, 0.46, 0.72],
  [0.46, 0.85, 0.37, 0.32, 0.82, 0.67, 0.59],
  [0.64, 0.69, 0.42, 0.58, 0.3, 0.46, 0.62],
  [0.4, 0.74, 0.52, 0.88, 0.45, 0.66, 0.34],
];

/** 具体例の音声。録音には3つの素材が入っていて、取材は全体が1つの素材になる。 */
type Example = { source: string; title: string[]; materials: number[] };
const recording: Example = {
  source: "録音",
  title: ["朝会の", "記録"],
  materials: [0, 1, 2],
};
const interview: Example = {
  source: "取材",
  title: ["取材の", "記録"],
  materials: [3],
};
const examples = [recording, interview];

/** 自動で付く名前。並べて置くときは、配列の区切りで折り返す。 */
const materialTitles = [
  ["始まりの", "挨拶"],
  ["予定の", "確認"],
  ["道順の", "説明"],
  ["取材の", "記録"],
];

/** 図に反映する、ほかの設定の選択状態。 */
export type FigureSettings = {
  /** 個別の素材ファイルに分割する。 */
  split: boolean;
  /** 内容に合わせて名前を変更する。 */
  named: boolean;
};

const materialName = (k: number, named: boolean) =>
  named ? materialTitles[k] : [String(k + 1).padStart(3, "0")];
const resultName = (example: Example, { split, named }: FigureSettings) =>
  split
    ? materialName(example.materials[0], named)
    : named
      ? example.title
      : [example.source];

// 画面のどの図も同じ幅の座標で描き、アイコン・線・文字の大きさをそろえる。
const width = 256;
const icon = { w: 40, h: 30 };

function Figure({ height = 68, children }: { height?: number; children: ReactNode }) {
  return (
    <svg
      className="option-figure"
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/**
 * 音声ファイル。x は中心、y は上端。
 * plain は素材に分かれる前の音声、marked は素材の区間が記録された音声に使う。
 */
function File({
  x,
  y,
  materials,
  plain,
  marked,
}: {
  x: number;
  y: number;
  materials: number[];
  plain?: boolean;
  marked?: boolean;
}) {
  const left = x - icon.w / 2;
  const pitch = (icon.w - 6) / materials.length;
  // 素材の数によらず、線の数と太さをほぼ同じにする。
  const bars = materials.length > 1 ? 3 : 7;
  const step = (pitch - 2) / bars;
  return (
    <>
      <path
        className="option-figure-file"
        d={`M${left} ${y}h${icon.w - 7}l7 7v${icon.h - 7}h${-icon.w}z`}
      />
      {materials.map((k, i) => {
        const start = left + 3 + i * pitch;
        return (
          <g
            key={k}
            className={plain ? "option-figure-plain" : `option-figure-material-${k}`}
          >
            {marked && (
              <rect
                className="option-figure-range"
                x={start + 0.5}
                y={y + 8}
                width={pitch - 1}
                height={19}
                rx={2}
              />
            )}
            {voices[k].slice(0, bars).map((peak, bar) => (
              <rect
                key={bar}
                x={start + 1 + (bar + 0.22) * step}
                y={y + 17.5 - peak * 8}
                width={step * 0.56}
                height={peak * 16}
                rx={step * 0.28}
              />
            ))}
          </g>
        );
      })}
    </>
  );
}

/** ファイル名。アイコンの下に、中央をそろえて添える。 */
function FileName({
  x,
  y,
  name,
  changed,
  wrap,
}: {
  x: number;
  y: number;
  name: string[];
  changed?: boolean;
  wrap?: boolean;
}) {
  const text = [...name.slice(0, -1), `${name[name.length - 1]}.wav`];
  return (
    <text className={changed ? undefined : "option-figure-note"} textAnchor="middle">
      {(wrap ? text : [text.join("")]).map((line, i) => (
        <tspan key={line} x={x} y={y + i * 13}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

function Arrow({ x, y }: { x: number; y: number }) {
  return (
    <path className="option-figure-arrow" d={`M${x - 8} ${y}h16m-5 -5l5 5l-5 5`} />
  );
}

/** 1つの音声が、1つの音声になる図。 */
function OneToOne({
  before,
  after,
}: Record<
  "before" | "after",
  {
    name: string[];
    materials: number[];
    plain?: boolean;
    marked?: boolean;
    changed?: boolean;
  }
>) {
  return (
    <Figure>
      {[before, after].map(({ name, changed, ...file }, i) => (
        <g key={i}>
          <File x={64 + i * 128} y={8} {...file} />
          <FileName x={64 + i * 128} y={51} name={name} changed={changed} />
        </g>
      ))}
      <Arrow x={128} y={23} />
    </Figure>
  );
}

export function KeepFileFigure({ named }: { named: boolean }) {
  const { source, materials } = recording;
  return (
    <OneToOne
      before={{ name: [source], materials, plain: true }}
      after={{
        name: resultName(recording, { split: false, named }),
        materials,
        marked: true,
        changed: named,
      }}
    />
  );
}

export function SplitFilesFigure({ named }: { named: boolean }) {
  return (
    <Figure>
      <File x={26} y={8} materials={recording.materials} plain />
      <FileName x={26} y={51} name={[recording.source]} />
      <Arrow x={65} y={23} />
      {recording.materials.map((k, i) => (
        <g key={k}>
          <File x={108 + i * 58} y={8} materials={[k]} />
          <FileName
            x={108 + i * 58}
            y={51}
            name={materialName(k, named)}
            changed={named}
            wrap
          />
        </g>
      ))}
    </Figure>
  );
}

export function TranscribeFigure() {
  return (
    <Figure>
      <File x={64} y={19} materials={recording.materials} />
      <Arrow x={114} y={34} />
      {[
        ["0:04", "始めましょう"],
        ["2:18", "予定の確認"],
        ["5:00", "道順の説明"],
      ].map(([time, said], i) => (
        <g key={time}>
          <text className="option-figure-note" x={142} y={17 + i * 21}>
            {time}
          </text>
          <text x={173} y={17 + i * 21}>
            {said}
          </text>
        </g>
      ))}
    </Figure>
  );
}

/** 改名しても拡張子は変わらない。分割するときは素材の、しないときは録音の名前が変わる。 */
export function RenameFigure({ split }: { split: boolean }) {
  const materials = split ? [recording.materials[0]] : recording.materials;
  return (
    <OneToOne
      before={{ name: resultName(recording, { split, named: false }), materials }}
      after={{
        name: resultName(recording, { split, named: true }),
        materials,
        changed: true,
      }}
    />
  );
}

// 保存先の図。左の2つのフォルダにある音声が、右のフォルダに保存される。
// 設定で変わるのは、右のファイルの見た目と名前だけにする。
const folderTop = 17;
const sources = [26, 79];
const results = [156, 214];

function Folder({ x, w = 48 }: { x: number; w?: number }) {
  return (
    <path
      className="option-figure-folder"
      d={`M${x - w / 2} ${folderTop + 45}v-45h15l4 5h${w - 19}v40z`}
    />
  );
}

/** 保存したファイル。分割した録音は、ファイルを重ねて複数あることだけを示す。 */
function SavedFile({
  x,
  example,
  settings,
}: {
  x: number;
  example: Example;
  settings: FigureSettings;
}) {
  const stacked = settings.split && example.materials.length > 1;
  const y = folderTop + (stacked ? 12 : 10);
  return (
    <>
      {stacked && (
        <path
          className="option-figure-file"
          d={`M${x - 18} ${y - 4}h${icon.w - 7}l7 7v${icon.h - 7}h${-icon.w}z`}
        />
      )}
      <File
        x={stacked ? x - 2 : x}
        y={y}
        materials={settings.split ? [example.materials[0]] : example.materials}
        marked={!settings.split}
      />
      <FileName
        x={x}
        y={76}
        name={resultName(example, settings)}
        changed={settings.named}
        wrap
      />
    </>
  );
}

function PlacementFigure({
  settings,
  children,
}: {
  settings: FigureSettings;
  children: ReactNode;
}) {
  return (
    <Figure height={92}>
      {examples.map((example, i) => (
        <g key={example.source}>
          <Folder x={sources[i]} />
          <File x={sources[i]} y={folderTop + 10} materials={example.materials} plain />
        </g>
      ))}
      <Arrow x={117} y={folderTop + 25} />
      {children}
      {examples.map((example, i) => (
        <SavedFile
          key={example.source}
          x={results[i]}
          example={example}
          settings={settings}
        />
      ))}
    </Figure>
  );
}

export function SameFolderFigure(settings: FigureSettings) {
  return (
    <PlacementFigure settings={settings}>
      {results.map((x) => (
        <Folder key={x} x={x} />
      ))}
    </PlacementFigure>
  );
}

export function OneFolderFigure(settings: FigureSettings) {
  return (
    <PlacementFigure settings={settings}>
      <Folder x={185} w={106} />
    </PlacementFigure>
  );
}

export function ContentFolderFigure(settings: FigureSettings) {
  return (
    <PlacementFigure settings={settings}>
      {["会議", "インタビュー"].map((name, i) => (
        <g key={name}>
          <Folder x={results[i]} />
          <text x={results[i]} y={11} textAnchor="middle">
            {name}
          </text>
        </g>
      ))}
    </PlacementFigure>
  );
}
