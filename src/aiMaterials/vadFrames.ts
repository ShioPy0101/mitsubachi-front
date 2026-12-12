export const maxVadSeconds = 2 * 60 * 60;

// 出力サンプル単位で位相を保持し、デコードされたパケットの境界で時刻がずれないようにする。
export class VadFrames {
  readonly #inputRate: number;
  readonly #frame = new Float32Array(1536);
  #length = 0;
  #weight = 0;
  #weightedSample = 0;

  constructor(inputRate: number) {
    this.#inputRate = inputRate;
  }

  *push(pcm: Float32Array, silence = 0): Generator<Float32Array> {
    for (let i = -silence; i < pcm.length; i++) {
      const sample = i < 0 ? 0 : pcm[i];
      let weight = 16000;
      while (weight > 0) {
        const share = Math.min(weight, this.#inputRate - this.#weight);
        this.#weightedSample += sample * share;
        this.#weight += share;
        weight -= share;
        if (this.#weight !== this.#inputRate) continue;

        this.#frame[this.#length++] = this.#weightedSample / this.#inputRate;
        this.#weight = 0;
        this.#weightedSample = 0;
        if (this.#length === this.#frame.length) {
          yield this.#frame;
          this.#length = 0;
        }
      }
    }
  }

  last() {
    if (this.#length === 0) return null;
    this.#frame.fill(0, this.#length);
    return this.#frame;
  }
}

export class SpeechRanges {
  readonly ranges: [number, number][] = [];
  #index = 0;
  #start = 0;
  #speechFrames = 0;
  #quietFrames = 0;

  push(probability: number) {
    if (probability >= 0.3) {
      if (!this.#speechFrames) this.#start = this.#index;
      this.#speechFrames += 1;
      this.#quietFrames = 0;
    } else if (probability < 0.25 && this.#speechFrames) {
      this.#quietFrames += 1;
    }
    this.#index += 1;
    // 現行Silero Legacyと同じ96msフレーム、発話閾値、終端待ちを使う。
    if (this.#quietFrames >= 14) this.finish(this.#index * 96);
  }

  finish(endMs: number) {
    const startMs = this.#start * 96;
    if (this.#speechFrames >= 4 && endMs > startMs) this.ranges.push([startMs, endMs]);
    this.#speechFrames = 0;
    this.#quietFrames = 0;
  }
}
