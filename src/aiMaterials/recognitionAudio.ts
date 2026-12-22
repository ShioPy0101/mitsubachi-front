// 認識用の音声（端末での発話検出・文字起こし）にだけ掛ける前処理。元ファイル・分割素材・再生音声・波形には掛けない。
// 1. アップワードコンプレッション：小さい音を持ち上げ、大きい音は下げない。
// 2. ピークノーマライゼーション：録音の最大振幅を一定の値にそろえ、録音レベルの違いをなくす。
// サーバーの発話検出（固定しきい値の無音検出）は背景雑音がしきい値を超えて間が失われるため元の音声のまま読み、
// サーバーは文字起こしに送る音声にだけ掛ける。
// サーバー（mitsubachi-go の internal/domain/audio/upward.go）と同じ計算・同じ値。変えるときは両方を変える。
// 値は録音全体が極端に小さい実録音（ピーク -50〜-31 dBFS の駅の放送）と、通常の録音を 44〜49 dB 下げた録音で決めた。
// Silero が元の録音の発話を見つけた割合は 27% から 89% になり、Gemini の文字や時刻は変わらなかった。

// しきい値もニーもない連続したゲイン曲線：gain_dB = (1 - 1/ratio) × (−level_dB)。出力のレベルは level/ratio（dB）になり、
// フルスケールはそのまま、小さい音ほど大きく持ち上げる。下げることはない。レベルは信号に合わせて即座に上がり、
// releaseMs で下がるピーク検出（Giannoulis, Massberg, Reiss「Digital Dynamic Range Compressor Design—A Tutorial
// and Analysis」JAES 60(6), 2012 の式 17 をアタックなしで使う）。レベルが標本の大きさを下回らないので、無音のあとの
// 立ち上がりも音そのもの以上には持ち上がらず、±1 を超えない。floorDb より下（デジタル無音）は数えないので、
// ゲインは (1 - 1/ratio) × (−floorDb) まで。先読みしないので遅延は無く、長さも変わらない。
export const recognitionUpward = { ratio: 2, releaseMs: 150, floorDb: -90 };

// 圧縮後のピークをそろえる値。1 dB の余裕で MP3 にしても検証用の録音で標本がクリップしなかった。
// 最大ゲインは、ごく小さな雑音だけのデジタル無音をフルスケールまで持ち上げないための上限。
export const recognitionPeakDb = -1;
export const recognitionPeakMaximumDb = 60;

type Upward = typeof recognitionUpward;

export class UpwardCompressor {
  readonly #release: number;
  readonly #floor: number;
  readonly #exponent: number;
  #level = 0;

  constructor(sampleRate: number, settings: Upward = recognitionUpward) {
    this.#release = Math.exp(-1 / ((settings.releaseMs / 1000) * sampleRate));
    this.#floor = Math.pow(10, settings.floorDb / 20);
    this.#exponent = 1 / settings.ratio - 1;
  }

  // 標本（±1 が最大）をその場で持ち上げ、±1 に収める。状態は呼び出しをまたいで続く。
  process(samples: Float32Array) {
    for (let index = 0; index < samples.length; index++) {
      const sample = samples[index];
      const magnitude = Math.abs(sample);
      this.#level = Math.max(
        magnitude,
        this.#release * this.#level + (1 - this.#release) * magnitude,
      );
      // 10^(gain_dB/20) = level^(1/ratio - 1)（1 未満のレベル）。
      const gain = Math.pow(
        Math.min(Math.max(this.#level, this.#floor), 1),
        this.#exponent,
      );
      samples[index] = Math.min(Math.max(sample * gain, -1), 1);
    }
    return samples;
  }
}

// ピーク（標本の絶対値の最大、フルスケール 1）を targetDb にする倍率。maximumDb まで。無音はそのまま。
export function peakGain(
  peak: number,
  targetDb = recognitionPeakDb,
  maximumDb = recognitionPeakMaximumDb,
) {
  if (peak <= 0) return 1;
  return Math.min(Math.pow(10, targetDb / 20) / peak, Math.pow(10, maximumDb / 20));
}

export function peakOf(samples: Float32Array, peak = 0) {
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  return peak;
}

export function applyGain(samples: Float32Array, gain: number) {
  if (gain === 1) return samples;
  for (let index = 0; index < samples.length; index++)
    samples[index] = Math.min(Math.max(samples[index] * gain, -1), 1);
  return samples;
}

// メモリ上の音声全体に、圧縮・ピークノーマライゼーションの順にその場で掛ける。
export function prepareRecognitionAudio(samples: Float32Array, sampleRate: number) {
  new UpwardCompressor(sampleRate).process(samples);
  return applyGain(samples, peakGain(peakOf(samples)));
}
