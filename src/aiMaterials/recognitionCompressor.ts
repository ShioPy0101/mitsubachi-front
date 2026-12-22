// 認識用の音声（端末での発話検出・文字起こし）にだけ掛けるダイナミックレンジ圧縮。元ファイル・分割素材・波形には掛けない。
// 小さい発話を拾いやすくするためで、背景雑音も持ち上がる。サーバーの発話検出（固定しきい値の無音検出）は
// 雑音がしきい値を超えて間が失われるため元の音声のまま読み、サーバーは文字起こしに送る音声にだけ掛ける。
// Giannoulis, Massberg, Reiss「Digital Dynamic Range Compressor Design—A Tutorial and Analysis」
// (JAES 60(6), 2012) のフィードフォワード型：標本の dB 値にソフトニーの静特性を掛け、
// その減衰量をアタック・リリースの分岐型ピーク検出で平滑化し、メイクアップゲインを足す。
// 先読みしないので遅延は無く、長さも変わらない。
// サーバー（mitsubachi-go の internal/domain/audio/compressor.go）と同じ計算・同じ値。変えるときは両方を変える。
// 値は音声向けの一般的な設定（-30 dBFS、4:1、ソフトニー 10 dB、アタック 5 ms、リリース 150 ms）で、
// メイクアップ 12 dB は検証用の録音で小さい発話がすべて発話検出に入った値。
export const recognitionDynamics = {
  thresholdDb: -30,
  ratio: 4,
  kneeDb: 10,
  attackMs: 5,
  releaseMs: 150,
  makeupDb: 12,
};

type Dynamics = typeof recognitionDynamics;

const minimumLevelDb = -120;

export class RecognitionCompressor {
  readonly #settings: Dynamics;
  readonly #attack: number;
  readonly #release: number;
  readonly #slope: number;
  readonly #kneeLow: number;
  readonly #kneeTop: number;
  #reduction = 0;

  constructor(sampleRate: number, settings: Dynamics = recognitionDynamics) {
    const coefficient = (ms: number) => Math.exp(-1 / ((ms / 1000) * sampleRate));
    this.#settings = settings;
    this.#attack = coefficient(settings.attackMs);
    this.#release = coefficient(settings.releaseMs);
    this.#slope = 1 / settings.ratio - 1;
    this.#kneeLow = settings.thresholdDb - settings.kneeDb / 2;
    this.#kneeTop = settings.thresholdDb + settings.kneeDb / 2;
  }

  #staticReduction(level: number) {
    if (level <= this.#kneeLow) return 0;
    if (level < this.#kneeTop) {
      const over = level - this.#kneeLow;
      return (-this.#slope * over * over) / (2 * this.#settings.kneeDb);
    }
    return -this.#slope * (level - this.#settings.thresholdDb);
  }

  // 標本（±1 が最大）をその場で圧縮し、±1 に収める。状態は呼び出しをまたいで続く。
  process(samples: Float32Array) {
    for (let index = 0; index < samples.length; index++) {
      const sample = samples[index];
      const magnitude = Math.abs(sample);
      const level =
        magnitude > 0
          ? Math.max(20 * Math.log10(magnitude), minimumLevelDb)
          : minimumLevelDb;
      const target = this.#staticReduction(level);
      const coefficient = target > this.#reduction ? this.#attack : this.#release;
      this.#reduction = coefficient * this.#reduction + (1 - coefficient) * target;
      const gain = Math.pow(10, (this.#settings.makeupDb - this.#reduction) / 20);
      samples[index] = Math.min(Math.max(sample * gain, -1), 1);
    }
    return samples;
  }
}
