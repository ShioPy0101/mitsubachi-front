// 音量の自動調整：録音全体を1つの利得で揃える。発話検出・素材・文字起こしが同じ音声を聞く。
// 利得は時刻を変えず、発話と背景雑音の比も変えない（間ごとに利得を変える方式は無音部分の雑音を持ち上げる）。
// サーバー（mitsubachi-go の internal/domain/audio/loudness.go）と同じ方法・同じ値で、
// 16 kHz モノラルの音声から ITU-R BS.1770-4 の統合ラウドネスを測る。

export const loudnessSampleRate = 16000;
// 揃えるラウドネス。
const targetLufs = -20;
// 静かな録音を上げる上限（背景雑音も同じだけ上がる）。
const maximumBoostDb = 20;
// 大きな録音を下げる上限。
const maximumCutDb = 20;
// 大きい標本を上げてよい上限。
const peakCeilingDbfs = -1;
// 上限を超えてよい標本の割合（0.01%）。数ミリ秒の打撃音で静かな録音が上がらなくならないようにする。
const peakShare = 1e-4;
// 背景を上げてよい上限。100 ms ごとの RMS の下位 10%（背景の床）がこれを超えない範囲でだけ上げる。
// 静かでも雑音の多い録音を上げると、雑音が無音検出のしきい値を超えて間が見つからなくなる。
const floorCeilingDbfs = -50;
const floorShare = 0.1;
// これより静かな区間（デジタル無音・フェード）は背景の床に数えない。
const digitalSilenceDbfs = -90;

const step = loudnessSampleRate / 10; // 100 ms。400 ms のブロックを 75% 重ねる。
const blockSteps = 4;
const absoluteGate = -70;
const relativeGateLu = -10;
const fullScale = 32768;

export type Loudness = {
  measured: boolean;
  integratedLufs: number;
  peakDbfs: number;
  // 背景の床（RMS）。デジタル無音しか無いときは -Infinity。
  floorDbfs: number;
};

type Biquad = {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  x1: number;
  x2: number;
  y1: number;
  y2: number;
};

function biquad(b0: number, b1: number, b2: number, a1: number, a2: number): Biquad {
  return { b0, b1, b2, a1, a2, x1: 0, x2: 0, y1: 0, y2: 0 };
}

function stepFilter(f: Biquad, x: number) {
  const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
  f.x2 = f.x1;
  f.x1 = x;
  f.y2 = f.y1;
  f.y1 = y;
  return y;
}

// BS.1770 の K 特性を、アナログの原型から標本化周波数に合わせて求める（libebur128 と同じ）。
function kWeighting(rate: number): [Biquad, Biquad] {
  const shelfF0 = 1681.974450955533;
  const shelfGainDb = 3.999843853973347;
  const shelfQ = 0.7071752369554196;
  let k = Math.tan((Math.PI * shelfF0) / rate);
  const vh = 10 ** (shelfGainDb / 20);
  const vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / shelfQ + k * k;
  const shelf = biquad(
    (vh + (vb * k) / shelfQ + k * k) / a0,
    (2 * (k * k - vh)) / a0,
    (vh - (vb * k) / shelfQ + k * k) / a0,
    (2 * (k * k - 1)) / a0,
    (1 - k / shelfQ + k * k) / a0,
  );
  const highF0 = 38.13547087602444;
  const highQ = 0.5003270373238773;
  k = Math.tan((Math.PI * highF0) / rate);
  a0 = 1 + k / highQ + k * k;
  const high = biquad(1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / highQ + k * k) / a0);
  return [shelf, high];
}

function blockLoudness(power: number) {
  return -0.691 + 10 * Math.log10(power);
}

// 16 kHz モノラルの標本を順に受け取って測る。100 ms ごとのエネルギーと振幅の度数だけを持つ。
// 標本はサーバーと同じく 16 ビットに丸めてから測る。
export class LoudnessMeter {
  readonly #shelf: Biquad;
  readonly #high: Biquad;
  readonly #amplitudes = new Float64Array(fullScale + 1);
  readonly #steps: number[] = [];
  // K 特性を掛ける前の 100 ms ごとの平均二乗。
  readonly #rawSteps: number[] = [];
  #sum = 0;
  #raw = 0;
  #count = 0;
  #samples = 0;

  constructor() {
    [this.#shelf, this.#high] = kWeighting(loudnessSampleRate);
  }

  write(samples: Float32Array, length = samples.length) {
    for (let index = 0; index < length; index++) {
      const sample = Math.max(
        -fullScale,
        Math.min(fullScale - 1, Math.round(samples[index] * fullScale)),
      );
      this.#amplitudes[Math.abs(sample)]++;
      this.#samples++;
      const x = sample / fullScale;
      const y = stepFilter(this.#high, stepFilter(this.#shelf, x));
      this.#sum += y * y;
      this.#raw += x * x;
      if (++this.#count === step) {
        this.#steps.push(this.#sum / step);
        this.#rawSteps.push(this.#raw / step);
        this.#sum = 0;
        this.#raw = 0;
        this.#count = 0;
      }
    }
  }

  loudness(): Loudness {
    const blocks: number[] = [];
    for (let i = 0; i + blockSteps <= this.#steps.length; i++) {
      let power = 0;
      for (let j = i; j < i + blockSteps; j++) power += this.#steps[j];
      blocks.push(power / blockSteps);
    }
    const gated = (threshold: number): [number, number] => {
      let sum = 0;
      let n = 0;
      for (const power of blocks) {
        if (power > 0 && blockLoudness(power) > threshold) {
          sum += power;
          n++;
        }
      }
      return [sum, n];
    };
    const none = { measured: false, integratedLufs: 0, peakDbfs: 0, floorDbfs: 0 };
    let [sum, n] = gated(absoluteGate);
    if (n === 0) return none;
    [sum, n] = gated(Math.max(blockLoudness(sum / n) + relativeGateLu, absoluteGate));
    if (n === 0) return none;
    const allowed = Math.floor(peakShare * this.#samples);
    let above = 0;
    let peak = 0;
    for (let amplitude = fullScale; amplitude > 0; amplitude--) {
      if (above + this.#amplitudes[amplitude] > allowed) {
        peak = amplitude;
        break;
      }
      above += this.#amplitudes[amplitude];
    }
    if (peak === 0) return none;
    return {
      measured: true,
      integratedLufs: blockLoudness(sum / n),
      peakDbfs: 20 * Math.log10(peak / fullScale),
      floorDbfs: this.#floor(),
    };
  }

  #floor() {
    const levels = this.#rawSteps
      .filter((power) => power > 0)
      .map((power) => 10 * Math.log10(power))
      .filter((level) => level > digitalSilenceDbfs)
      .sort((a, b) => a - b);
    if (levels.length === 0) return -Infinity;
    return levels[Math.floor(floorShare * (levels.length - 1))];
  }
}

// 0.1 dB に丸める（サーバーの math.Round と同じく、半分は 0 から遠い方へ）。
function roundTenth(value: number) {
  return (Math.sign(value) * Math.round(Math.abs(value) * 10)) / 10;
}

// -20 LUFS に揃える利得（dB、0.1 dB 単位）。±20 dB に収め、上げるときだけ大きい標本が
// -1 dBFS を、背景の床が -50 dBFS を超えない範囲にとどめる。測れない録音（短い・無音）は 0。
export function normalizationGain(loudness: Loudness) {
  if (!loudness.measured || !Number.isFinite(loudness.integratedLufs)) return 0;
  let gain = Math.min(
    Math.max(targetLufs - loudness.integratedLufs, -maximumCutDb),
    maximumBoostDb,
  );
  if (gain > 0)
    gain = Math.min(
      gain,
      Math.max(peakCeilingDbfs - loudness.peakDbfs, 0),
      Math.max(floorCeilingDbfs - loudness.floorDbfs, 0),
    );
  return roundTenth(gain) || 0;
}

// 標本に利得を掛ける（浮動小数のまま、切り詰めない）。
export function applyGain(samples: Float32Array, gainDb: number) {
  if (!gainDb) return samples;
  const factor = 10 ** (gainDb / 20);
  for (let index = 0; index < samples.length; index++) samples[index] *= factor;
  return samples;
}
