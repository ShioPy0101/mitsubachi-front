import type { ReactNode } from "react";

// mitsubachi-lp の図（src/landing/figures.ts）と、波形・線・フォルダの描き方をそろえる。
// 1つの輪郭が1つの音声ファイル、1つの色が1つの素材を表す。

/** LP の peaks.json から、声のまとまりごとに取り出した音の高さ。 */
const voices = [
  [0.32, 0.36, 0.61, 0.48, 0.36, 0.46, 0.72],
  [0.46, 0.85, 0.37, 0.32, 0.82, 0.67, 0.59],
  [0.64, 0.69, 0.42, 0.58, 0.3, 0.46, 0.62],
  [
    0.4, 0.74, 0.52, 0.88, 0.45, 0.66, 0.34, 0.58, 0.8, 0.42, 0.7, 0.36, 0.62, 0.9, 0.5,
    0.38, 0.72, 0.46, 0.84, 0.56, 0.4,
  ],
];

/** 具体例の音声。録音には3つの素材が入っていて、取材は全体が1つの素材になる。 */
type Example = { source: string; title: string; materials: number[] };
const recording: Example = {
  source: "録音",
  title: "朝会の記録",
  materials: [0, 1, 2],
};
const interview: Example = { source: "取材", title: "取材の記録", materials: [3] };
const materialTitles = ["始まりの挨拶", "予定の確認", "道順の説明", "取材の記録"];

/** 図に反映する、ほかの設定の選択状態。 */
export type FigureSettings = {
  /** 個別の素材ファイルに分割する。 */
  split: boolean;
  /** 内容に合わせて名前を変更する。 */
  named: boolean;
};

/** 処理した後の1つのファイル。素材が複数あるのは、分割せずに区間を記録したもの。 */
type Output = { name: string; materials: number[] };

const numbered = (index: number) => String(index + 1).padStart(3, "0");
const materialName = (k: number, index: number, named: boolean) =>
  `${named ? materialTitles[k] : numbered(index)}.wav`;

function outputs(example: Example, { split, named }: FigureSettings): Output[] {
  if (!split)
    return [
      {
        name: `${named ? example.title : example.source}.wav`,
        materials: example.materials,
      },
    ];
  return example.materials.map((k, index) => ({
    name: materialName(k, index, named),
    materials: [k],
  }));
}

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
      // どの図も同じ倍率を上限にして、文字と線の大きさをそろえる。
      style={{ maxWidth: (width * 280) / 240 }}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** x は左端、y は中心。plain は、素材に分かれる前の音声に使う。 */
function Wave({ k, x, y, w, h, plain }: Box & { k: number; plain?: boolean }) {
  // 小さなファイルでは、ほかの素材と同じ太さの線になる数だけを描く。
  const peaks = w < 20 ? voices[k].slice(0, 7) : voices[k];
  const step = w / peaks.length;
  const width = step * 0.52;
  return (
    <g className={plain ? "option-figure-plain" : `option-figure-material-${k}`}>
      {peaks.map((peak, i) => (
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

function File({ x, y, w, h, fold = 8 }: Box & { fold?: number }) {
  return (
    <path
      className="option-figure-file"
      d={`M${x} ${y}h${w - fold}l${fold} ${fold}v${h - fold}h${-w}z`}
    />
  );
}

function Name({
  x,
  y,
  center,
  changed,
  light,
  children,
}: {
  x: number;
  y: number;
  center?: boolean;
  changed?: boolean;
  /** 幅の限られた一覧では、変わった名前を太字にせず色だけで示す。 */
  light?: boolean;
  children: ReactNode;
}) {
  return (
    <text
      className={
        !changed ? "option-figure-note" : light ? undefined : "option-figure-name"
      }
      x={x}
      y={y}
      textAnchor={center ? "middle" : undefined}
    >
      {children}
    </text>
  );
}

/** 素材が続けて入っている、1つの音声ファイル。marked は、素材の区間が記録されたもの。 */
function Recording({
  x,
  y,
  w,
  h,
  materials = recording.materials,
  plain,
  marked,
}: Box & { materials?: number[]; plain?: boolean; marked?: boolean }) {
  const small = h < 30;
  const inset = small ? 2.5 : 6;
  const pitch = (w - inset * 2 + 1.5) / materials.length;
  const top = small ? 4 : 10;
  const center = y + (h + top) / 2 - inset / 2;
  return (
    <>
      <File x={x} y={y} w={w} h={h} fold={small ? 4 : 8} />
      {materials.map((k, i) => (
        <g key={k}>
          {marked && (
            <rect
              className={`option-figure-range option-figure-material-${k}`}
              x={x + inset + i * pitch}
              y={y + top}
              width={pitch - 1.5}
              height={h - top - inset}
              rx={small ? 1 : 3}
            />
          )}
          <Wave
            k={k}
            x={x + inset + i * pitch + (small ? 0.5 : 2)}
            y={center}
            w={pitch - (small ? 2.5 : 5.5)}
            h={(h - top - inset) * 0.9}
            plain={plain}
          />
        </g>
      ))}
    </>
  );
}

function Arrow({ x = 105, y = 36 }: { x?: number; y?: number }) {
  return <path className="option-figure-arrow" d={`M${x} ${y}h14m-5 -5l5 5l-5 5`} />;
}

export function KeepFileFigure({ named }: { named: boolean }) {
  const [after] = outputs(recording, { split: false, named });
  return (
    <Figure>
      <Recording x={4} y={6} w={92} h={42} plain />
      <Name x={50} y={64} center>
        {recording.source}.wav
      </Name>
      <Arrow y={27} />
      <Recording x={134} y={6} w={92} h={42} marked />
      <Name x={180} y={64} center changed={named}>
        {after.name}
      </Name>
    </Figure>
  );
}

export function SplitFilesFigure({ named }: { named: boolean }) {
  return (
    <Figure>
      <Recording x={2} y={6} w={76} h={42} plain />
      <Name x={40} y={64} center>
        {recording.source}.wav
      </Name>
      <Arrow x={84} y={27} />
      {outputs(recording, { split: true, named }).map(({ name, materials }, i) => (
        <g key={name}>
          <Recording x={105} y={4 + i * 23} w={26} h={18} materials={materials} />
          <Name x={135} y={17.5 + i * 23} changed={named}>
            {name}
          </Name>
        </g>
      ))}
    </Figure>
  );
}

export function TranscribeFigure() {
  return (
    <Figure>
      <Recording x={4} y={14} w={92} h={44} />
      <Arrow x={105} />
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

/** 改名しても拡張子は変わらない。分割するときは素材の、しないときは録音の名前が変わる。 */
export function RenameFigure({ split }: { split: boolean }) {
  const [before] = outputs(recording, { split, named: false });
  const [after] = outputs(recording, { split, named: true });
  const w = split ? 48 : 84;
  return (
    <Figure>
      {[52, 178].map((center) => (
        <Recording
          key={center}
          x={center - w / 2}
          y={6}
          w={w}
          h={36}
          materials={before.materials}
        />
      ))}
      <Arrow x={108} y={24} />
      <Name x={52} y={60} center>
        {before.name}
      </Name>
      <Name x={178} y={60} center changed>
        {after.name}
      </Name>
    </Figure>
  );
}

// 保存先の図。左に元の音声が入っている2つのフォルダ、右に処理した後のフォルダを置く。
// 位置と大きさは設定で変えず、フォルダの中身だけを変える。
const placed = { x: 69, w: 121, row: 15 };

function Folder({ x, y, w, h, label }: Box & { label?: string }) {
  return (
    <>
      <path
        className="option-figure-folder"
        d={`M${x} ${y + h}V${y}h16l5 6h${w - 21}v${h - 6}z`}
      />
      {label && (
        <text className="option-figure-folder-name" x={x + 6} y={y + 19}>
          {label}
        </text>
      )}
    </>
  );
}

function SourceFolder({ y, example }: { y: number; example: Example }) {
  return (
    <>
      <Folder x={1} y={y} w={55} h={52} />
      <Recording x={7.5} y={y + 12} w={42} h={20} materials={example.materials} plain />
      <Name x={28.5} y={y + 46} center>
        {example.source}.wav
      </Name>
    </>
  );
}

/** 処理した後のファイルを、フォルダの中に上から並べる。 */
function Files({
  y,
  files,
  split,
  named,
}: FigureSettings & { y: number; files: Output[] }) {
  return (
    <>
      {files.map(({ name, materials }, i) => (
        <g key={name}>
          <Recording
            x={placed.x + 3.5}
            y={y + i * placed.row}
            w={split ? 14 : 24}
            h={13}
            materials={materials}
            marked={!split}
          />
          <Name
            x={placed.x + (split ? 20 : 31)}
            y={y + 11 + i * placed.row}
            changed={named}
            light
          >
            {name}
          </Name>
        </g>
      ))}
    </>
  );
}

/** 元のフォルダから、保存先のフォルダへの線。 */
function Route({ from, to }: { from: number; to: number }) {
  return (
    <path
      className="option-figure-arrow"
      d={`M58.5 ${from}C64 ${from} 60 ${to} 67 ${to}m-3.5 -3.5l3.5 3.5l-3.5 3.5`}
    />
  );
}

function PlacementFigure({ children }: { children: ReactNode }) {
  return (
    <Figure width={191} height={142}>
      <SourceFolder y={8} example={recording} />
      <SourceFolder y={82} example={interview} />
      {children}
    </Figure>
  );
}

export function SameFolderFigure(settings: FigureSettings) {
  return (
    <PlacementFigure>
      {[recording, interview].map((example, i) => (
        <g key={example.source}>
          <Route from={37 + i * 74} to={37 + i * 74} />
          <Folder x={placed.x} y={3 + i * 74} w={placed.w} h={62} />
          <Files y={13 + i * 74} files={outputs(example, settings)} {...settings} />
        </g>
      ))}
    </PlacementFigure>
  );
}

export function OneFolderFigure(settings: FigureSettings) {
  const [first, second] = [recording, interview].map((example) =>
    outputs(example, settings),
  );
  // 同じ名前のファイルは上書きせず、後から入る方に番号が付く。
  const gathered = second.map((file) =>
    first.some(({ name }) => name === file.name)
      ? { ...file, name: file.name.replace(".wav", "（1）.wav") }
      : file,
  );
  return (
    <PlacementFigure>
      <Route from={37} to={66} />
      <Route from={111} to={82} />
      <Folder x={placed.x} y={34} w={placed.w} h={78} />
      <Files y={45} files={[...first, ...gathered]} {...settings} />
    </PlacementFigure>
  );
}

/** 具体例の既存のフォルダ。materials は、分割したときに入る素材。 */
const contentFolders = [
  { label: "会議", y: 1, h: 56, materials: [0, 1] },
  { label: "道案内", y: 61, h: 38, materials: [2] },
  { label: "インタビュー", y: 103, h: 38, materials: [3] },
];

export function ContentFolderFigure(settings: FigureSettings) {
  const files = [recording, interview].flatMap((example) => outputs(example, settings));
  return (
    <PlacementFigure>
      {contentFolders.map(({ label, y, h, materials }, i) => {
        // 分割しないときは、録音全体の内容（先頭の素材）に合うフォルダへ1つのまま入る。
        const own = files.filter((file) => materials.includes(file.materials[0]));
        return (
          <g key={label}>
            {own.length > 0 && <Route from={i < 2 ? 37 : 111} to={y + h / 2 + 2} />}
            <Folder x={placed.x} y={y} w={placed.w} h={h} label={label} />
            <Files y={y + 23} files={own} {...settings} />
          </g>
        );
      })}
    </PlacementFigure>
  );
}
