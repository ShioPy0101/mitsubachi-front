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

// 発話検出の1フレーム（16 kHz の 1536 サンプル）。
export const vadFrameMs = 96;
const quietBelow = 0.25;

// 素材の区間（SpeechRanges）と同じ推論から、静かでないフレームを1フレーム1ビットで残す。
// 先頭のフレームが先頭バイトの最上位ビット。サーバーはここから AI認識用の範囲を作る。
export class VoicedFrames {
  #bytes = new Uint8Array(1024);
  #count = 0;

  push(probability: number) {
    const index = this.#count++;
    if (index >> 3 >= this.#bytes.length) {
      const grown = new Uint8Array(this.#bytes.length * 2);
      grown.set(this.#bytes);
      this.#bytes = grown;
    }
    if (probability >= quietBelow) this.#bytes[index >> 3] |= 0x80 >> (index & 7);
  }

  get count() {
    return this.#count;
  }

  base64() {
    const bytes = this.#bytes.subarray(0, (this.#count + 7) >> 3);
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    return btoa(binary);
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
    } else if (probability < quietBelow && this.#speechFrames) {
      this.#quietFrames += 1;
    }
    this.#index += 1;
    // 現行Silero Legacyと同じ96msフレーム、発話閾値、終端待ちを使う。
    if (this.#quietFrames >= 14) this.finish(this.#index * vadFrameMs);
  }

  finish(endMs: number) {
    const startMs = this.#start * vadFrameMs;
    if (this.#speechFrames >= 4 && endMs > startMs) this.ranges.push([startMs, endMs]);
    this.#speechFrames = 0;
    this.#quietFrames = 0;
  }
}
