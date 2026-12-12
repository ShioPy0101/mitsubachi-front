# 鉄道の実録音を使った発話区間検出の比較

| 処理         | 判定と用途                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| 無音検出     | FFmpeg `silencedetect` が一定時間しきい値を下回る区間を検出する。走行音のように連続する音は残りやすい。 |
| 雑音抑制     | RNNoiseが検出用の音声に含まれる雑音を減衰させる。発話区間の判定とMP3生成は後段で行う。                  |
| 発話区間検出 | WebRTC VADやSilero VADがフレームごとに発話を判定し、元音声上の範囲を得る。                              |

## 実測

公開録音のプレビューを使用した。FFmpeg 4.4.2 は Go の既定値と同じ `silencedetect=n=-35dB:d=0.5` を使用した。無音検出の列は余白や短区間の除外を適用する前の非無音時間。WebRTC VAD は Ubuntu の `libwebrtc_audio_processing` で16 kHz・20 ms・モード2を使用した。Silero Legacyは16 kHzのモノラル音声を既存の `@ricky0123/vad-web` で処理した。RNNoise系の比較では FFmpeg `arnndn` と元の `std.rnnn` モデルを使用し、同じSileroに入力した。

| 実録音                                    | 無音検出で残る秒数 | WebRTC VADの陽性秒数 | Silero Legacyの候補秒数（区間数） | RNNoise 50%＋Sileroの候補秒数 | RNNoise 100%＋Sileroの候補秒数 |
| ----------------------------------------- | -----------------: | -------------------: | --------------------------------: | ----------------------------: | -----------------------------: |
| 東京の車両・ドア・放送（28.9秒）          |               28.9 |                 28.8 |                         22.1（4） |                          11.9 |                            4.1 |
| タリンの車内・走行音・停車案内（229.4秒） |              228.7 |                198.3 |                         16.9（6） |                          12.0 |                            2.3 |
| パリの地下鉄車内（先頭600秒）             |              594.6 |                438.1 |                       135.5（21） |                          56.2 |                              0 |

録音の発話正解ラベルは作成していない。表は出力の差を比較したもので、適合率・再現率や雑音抑制による精度改善の測定値ではない。風切り音に限定した評価は未実施。

パリの600秒を44.1 kHzのモノラルWAVに変換し、ビルド成果物のVAD WorkerをNode上で起動した検証では、19区間・113.1秒を返した。元ファイルのSHA-256と結果のSHA-256は一致した。入力変換とリサンプラーが異なるため、表の既存VADとは候補数が異なる。実ブラウザのコーデックと既存DriveItem取得経路は別途確認が必要。

## 実装方針

- Silero Legacyを継続し、Workerで音声を順次デコード・再サンプルする。モデルの状態は録音内で維持し、発話候補の時間範囲だけを保持する。既存Drive素材は端末内の非公開一時領域で処理し、通常完了やキャンセル時に削除する。
- WebRTC VADは短いPCMフレームを入力とする軽量な候補。今回の比較では走行音を含む録音で発話判定の時間が長く、現在の既定には採用しない。
- RNNoiseはWebAssemblyで動かせる前処理の候補。この比較では抑制量によって候補が大きく減ったため、既定では適用しない。導入する場合は弱い発話を含む正解ラベル付き実録音で評価し、処理結果の時間だけをGoに渡す。
- VADは2時間・100 MiBまで、1件のジョブで登録できる分割区間は100件。ブラウザ文字起こしの上限とは別に扱う。MP3はGo・FFmpegが元音声から生成する。

録音の出典は [RutgerMuller / 東京](https://freesound.org/people/RutgerMuller/sounds/364863/)、[jrosin / タリン](https://freesound.org/people/jrosin/sounds/209962/)、[kevp888 / パリ](https://freesound.org/people/kevp888/sounds/861973/)。パリの録音はCC BY、東京とタリンはCC0。音源そのものはリポジトリに含めていない。

技術資料は [Silero VAD](https://github.com/snakers4/silero-vad)、[WebRTC VAD](https://chromium.googlesource.com/external/webrtc/+/branch-heads/4606/common_audio/vad/vad_core.c)、[Xiph RNNoise](https://github.com/xiph/rnnoise)、[RNNoise WASM](https://github.com/shiguredo/rnnoise-wasm)、[FFmpeg用RNNoiseモデル](https://github.com/richardpl/arnndn-models)、[Mediabunnyの入力処理](https://mediabunny.dev/guide/reading-media-files)。
