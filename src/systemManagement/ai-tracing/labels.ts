// AI処理の記録に使うコードと、画面に出す言葉。記録にあるコードだけを訳し、知らないコードはそのまま出す。

export const events: Record<string, string> = {
  queued: "受付",
  claimed: "実行開始",
  saved: "端末の結果を保存",
  provider_post: "外部API送信",
  computation: "Gateway内の計算",
  stage_saved: "補正結果を保存",
  dispatched: "まとめて送信",
  completed: "完了",
  failed: "失敗",
  retry_scheduled: "再試行待ち",
  quota_wait: "利用枠の回復待ち",
  quota_waiting: "利用枠の回復待ち",
  quota_wait_cancelled: "利用枠待ちを取り消し",
  interrupted: "異常中断",
  usage_rejected: "使用量上限で拒否",
  settings_updated: "設定変更",
  policy_migrated: "AI利用ポリシーへ移行",
  policy_created: "ポリシーを追加",
  policy_updated: "ポリシーを変更",
  policy_deleted: "ポリシーを削除",
  policy_default_changed: "標準ポリシーを変更",
  policy_assigned: "所属ポリシーを変更",
  system_settings_updated: "共通設定を変更",
  provider_response: "使えなかった応答を保存",
  repacked: "短く組み直し",
  released: "未送信のまま戻した",
  retry_requested: "手動で再試行",
  started: "一括処理を開始",
  audio_metrics: "音声長の集計",
};

export const operations: Record<string, string> = {
  split: "音声分割",
  transcription: "クラウド文字起こし",
  browser_transcription: "ブラウザ文字起こし",
  summary: "クラウド補正・要約",
  collection_review: "全体補正",
  quota_wait: "利用枠待ち",
  tenant_settings: "組織設定",
  gateway_settings: "AI Gateway設定",
  devkit_gateway_settings: "開発用Gateway設定",
  membership_settings: "ユーザー設定",
  ai_usage_policy: "AI利用ポリシー",
  ai_system_settings: "AI共通設定",
};

export const failureSources = {
  mitsubachi: "Mitsubachi",
  gateway: "AI Gateway",
  gemini: "Gemini",
  workers_ai: "Cloudflare Workers AI",
} as const;

// 停止させた側。HTTP ステータスや失敗コードとは別に記録される。
export const failureClasses = {
  provider_error: "提供元の障害",
  provider_quota: "提供元の利用枠",
  network: "通信障害",
  provider_contract: "提供元の応答が API の形式に反する",
  provider_rejected: "提供元が内容を拒否",
  rejected: "Mitsubachi が結果を採用しなかった",
  apply_failed: "結果を反映できなかった",
  stale: "元データの変更で結果が古くなった",
  stalled: "待つ理由がないまま進展なし",
  timeout: "処理が時間内に終わらなかった",
  prerequisite: "前段の処理の失敗",
  internal: "Mitsubachi 内部の障害",
} as const;

export const failureReasons: Record<string, string> = {
  prepare_failed: "解析の準備に失敗",
  save_failed: "解析結果の保存に失敗",
  connection_failed: "Gatewayに接続できませんでした",
  invalid_response: "Gatewayからの応答を読み取れませんでした",
  gateway_http_error: "GatewayからHTTPエラーが返りました",
  usage_limit: "Gatewayの使用量上限（種類未記録）",
  development_limit: "開発用Gatewayのリクエスト回数上限",
  gateway_settings_unavailable: "Gatewayの上限設定を取得できませんでした",
  development_settings_unavailable: "開発用Gatewayの上限設定を取得できませんでした",
  invalid_development_signature: "開発用Gatewayが上限値の署名を確認できませんでした",
  gateway_monthly_cost: "Gatewayの月額費用上限",
  gateway_daily_gemini_calls: "Gatewayのクラウド補正・要約の日次呼び出し回数上限",
  gateway_daily_audio: "Gatewayの日次音声時間上限",
  gateway_rate: "Gatewayの毎分リクエスト数上限",
  gateway_concurrency: "Gatewayの同時実行数上限",
  gateway_duplicate_request: "Gatewayで処理中のリクエストと重複",
  provider_limit: "提供元のリクエスト制限",
  provider_rpm_limit: "提供元の毎分リクエスト数上限（RPM）",
  provider_error: "提供元で推論処理に失敗",
  provider_invalid_request: "提供元がリクエスト内容を拒否",
  invalid_provider_response: "提供元の応答が必要な形式を満たしませんでした",
  provider_output_truncated: "提供元の出力上限に達し、補正結果が途中で切れました",
  provider_invalid_json: "提供元の補正結果をJSONとして読み取れませんでした",
  provider_invalid_review_items: "提供元の補正結果が必要な形式ではありませんでした",
  gateway_authentication_failed: "Gatewayの送信元IPまたは認証設定を確認してください",
  meter_unavailable: "Gatewayの利用制限を確認できませんでした",
  inference_paused: "Gatewayの実行設定で推論が停止しています",
  review_source_unavailable: "全体補正の対象区間を取得できませんでした",
  review_prerequisite_failed:
    "文字起こしまたは要約が失敗したため全体補正を実行できませんでした",
  review_stale: "補正後に素材が変更されたため、古い結果を反映しませんでした",
  review_cancelled: "利用枠の回復待ちを取り消しました（失敗ではありません）",
  quota_wait_cancelled: "利用枠の回復待ちを取り消しました（失敗ではありません）",
  review_stalled: "待機理由がないまま30分以上進展がなかったため全体補正を止めました",
  ambiguous_transcription:
    "時刻のない文字をどの素材に含めるか決められないため、文字起こしをやり直します",
  distribute_failed: "文字起こしの結果を素材に振り分けられませんでした",
  quota_unavailable: "提供元の障害で全モデルが休止中のため待機しています",
  incomplete_transcription:
    "文字起こしの単語の時刻を素材に対応付けられませんでした（同じ音声は再送しません）",
  provider_incomplete_transcription: "提供元の文字起こし応答が不完全でした",
  transcription_missing:
    "提供元の応答に、この録音の使える文字起こしがありませんでした（無音ではありません）",
  provider_missing_timestamps: "提供元の文字起こしに単語の時刻がありませんでした",
  provider_invalid_timestamps: "提供元の文字起こしの単語の時刻が不正でした",
  invalid_batch: "文字起こしバッチの構成が不正でした",
  analysis_permit_failed: "文字起こしの実行許可を確認できませんでした",
  gateway_batch_above_quota: "1回の文字起こしが利用枠に収まらないため短く組み直します",
  review_invalid: "全体補正の区間または本文が検証条件を満たしませんでした",
  review_checkpoint_failed: "全体補正の結果を保存できませんでした",
  review_apply_rejected: "全体補正の反映条件を満たしませんでした",
  review_apply_failed: "全体補正の結果を反映できませんでした",
  review_timeout: "全体補正が時間内に完了しませんでした",
  provider_safety_block: "提供元の安全性チェックで停止",
  provider_timeout: "提供元の応答がタイムアウト",
  provider_unreachable: "提供元から応答がありませんでした",
  provider_response_interrupted: "提供元の応答が途中で途切れました",
  provider_invalid_decisions: "提供元の意思決定の応答が不正な形式でした",
  transport_error: "提供元との通信に失敗しました",
  request_aborted: "リクエストが中断されました",
  inference_error: "Gatewayの処理中にエラーが発生しました",
  quota_rpm: "1分のリクエスト数（RPM）の利用枠で待機",
  quota_tpm: "1分の入力トークン数（TPM）の利用枠で待機",
  quota_rpd: "1日のリクエスト数（RPD）の利用枠で待機",
  quota_tpd: "1日の入力トークン数（TPD）の利用枠で待機",
  quota_neurons_per_day: "1日のNeuron数の利用枠で待機",
  quota_concurrency: "同時実行数の利用枠で待機",
  quota_provider: "提供元が返した利用枠の上限で待機",
  quota_not_configured:
    "Gatewayにこのモデルの利用枠が設定されていません（PROVIDER_LIMITS）",
  quota_request_too_large: "1回の要求が利用枠に収まりません",
  provider_quota_exhausted: "提供元の利用枠が上限に達しました（回復後に自動再開）",
  provider_quota_disabled:
    "提供元でこのモデルの利用枠が0です（プロジェクトの設定を確認してください）",
  object_overloaded: "Gatewayの計算が混み合い、受け付けられませんでした",
  object_cpu_exceeded: "Gatewayの計算がCPU時間の上限を超えました",
  object_memory_exceeded: "Gatewayの計算がメモリーの上限を超えました",
  object_reset: "Gatewayの計算の実行環境が途中でリセットされました",
  object_unreachable: "Gatewayの計算の実行環境に接続できませんでした",
  object_error: "Gatewayの計算中にエラーが発生しました",
  station_search_failed: "Gatewayで駅・停留所を検索できませんでした",
  aborted: "待ち時間の上限に達したか、リクエストが中断されました",
};

// 外部AIを使わずにGatewayが行った計算。
export const computationNames: Record<string, string> = {
  station_correction: "駅・停留所の補正（候補検索・経路探索）",
  route_hints: "経路の参考情報の検索",
};
// stopped は計算の失敗ではない。外部AI側の記録と見比べられるよう、失敗と分ける。
export const computationOutcomes: Record<string, string> = {
  succeeded: "成功",
  stopped: "外部AIの回答がなく中断",
  rejected: "入力を読み取れず中止",
  failed: "失敗",
};
export const computationRuntimes: Record<string, string> = {
  durable_object: "Durable Object",
};

export const outcomes: Record<string, string> = {
  preparing: "前処理中",
  processing: "処理中",
  interrupted: "中断",
  completed: "完了",
  failed: "失敗",
};
export const stageNames: Record<string, string> = {
  split: "音声の前処理・発話区間検出",
  transcription: "文字起こし",
  assignment: "素材への割り当て",
  text_correction: "文章補正",
  proper_nouns: "固有名詞補正・意思決定",
  naming: "名前の変更",
  tagging: "タグ付け",
  apply: "結果の反映・保存",
};
export const stageStatuses: Record<string, string> = {
  succeeded: "成功",
  partial: "一部だけ",
  no_result: "結果なし",
  failed: "失敗",
  running: "処理中",
  waiting: "待機中",
  cancelled: "中断",
  not_applicable: "実行対象外",
  blocked: "未実行",
  unrecorded: "記録なし",
};
const stageReasons: Record<string, string> = {
  not_requested: "文字起こしを行わない設定でした",
  not_selected: "開始時の処理範囲に含まれていませんでした",
  nothing_requested: "音声の処理を行わない指定でした",
  disabled_by_user: "利用者が無効にしていました",
  disabled_by_policy: "開始時の組織の設定で無効でした",
  no_segments: "対象の素材がありませんでした",
  no_station_names: "対象になる固有名詞がありませんでした",
  no_candidates: "補正の候補がありませんでした",
  computation_failed:
    "外部AIの回答を受け取った後にGatewayの計算が失敗したため、固有名詞を補正していません",
  no_change: "実行しましたが、変更はありませんでした",
  answer_unusable: "応答を使えなかったため、文章補正の結果を確定しました",
  request_refused: "要求が受け付けられず、文章補正の結果を確定しました",
  no_title: "使える名前の案が得られず、名前を付けられませんでした",
  some_without_title: "一部は名前の案が得られず、元の名前のままです",
  naming_outcome_unrecorded:
    "名前は変わっていませんが、案が無かったのか、同じ名前だったのかの記録がありません",
  unanswered_materials: "応答に含まれなかった素材は、元の文章のままです",
  tag_call_failed: "タグを尋ねた呼び出しが失敗しました（ほかの結果は反映済み）",
  tagging_failed: "タグを付けられませんでした（ほかの結果は反映済み）",
  not_asked: "モデルに尋ねた記録がありません",
  transcript_partially_missing:
    "一部の音声は、提供元の応答の異常で文字起こしがありません（無音ではありません）",
  before_word_records: "語ごとの記録を始める前のジョブです",
  partial: "一部の結果だけを割り当てました",
  queue: "実行の順番を待っています",
  browser: "利用者のブラウザでの処理を待っています",
  browser_vad: "利用者のブラウザでの発話検出を待っています",
  quota_waiting: "利用枠の回復を待っています",
  retry_scheduled: "再試行の時刻を待っています",
  detecting: "発話区間を検出しています",
  generating: "素材を作っています",
  split_failed: "音声を分割できませんでした",
  source_unavailable: "元の音声を読み込めませんでした",
  worker_timeout: "処理が時間内に終わりませんでした",
  browser_vad_failed: "利用者のブラウザで発話検出に失敗しました",
  storage_limit_exceeded: "保存容量の上限に達しました",
  analysis_limit: "組織の利用上限に達しました",
  review_no_segments: "補正する素材がありませんでした",
  review_provider_failed: "提供元の失敗、または使えない応答でした",
};

export function stageReason(code: string, blockedBy?: string | null) {
  if (code === "previous_stage") {
    return blockedBy
      ? `「${stageNames[blockedBy] ?? blockedBy}」が終わらなかったため、行っていません`
      : "前の工程を待っています";
  }
  return stageReasons[code] ?? failureReasons[code] ?? code;
}

export const verdicts: Record<string, string> = {
  answered: "採用できる応答",
  unusable: "応答を利用不能と判定",
  provider_error: "提供元がエラーを返した",
  no_answer: "応答なし",
  undetermined: "判定の記録なし",
};
export const adoptions: Record<string, string> = {
  saved: "保存した",
  partly_saved: "一部だけ保存した",
  not_saved: "保存していない",
  rejected: "結果を受け付けなかった",
  pending: "処理中",
};
export const providers: Record<string, string> = {
  gemini: "Google Gemini",
  workers_ai: "Cloudflare Workers AI",
};

export function requestKind(operation: string, stage?: string | null) {
  if (operation === "transcription") return "文字起こし";
  if (operation === "summary") return "素材ごとの補正・要約";
  if (operation === "collection_review")
    return stage === "station_names" ? "固有名詞・タグの意思決定" : "文章補正・命名";
  return operation;
}

export const contentParts = {
  request: "送信内容",
  raw: "提供元の生レスポンス",
  parsed: "Gatewayの変換後",
  text: "抽出したテキスト",
  recovery: "除いた異常反復",
} as const;
export type ContentPart = keyof typeof contentParts;

// 保存されていない理由。別の段階の内容で代えず、無いことをそのまま伝える。
export const missingReasons: Record<string, string> = {
  audio_not_stored:
    "未保存です。送信した音声そのものは保存していません。元音声のどの範囲を送ったかは「送信した音声」で確認できます。",
  expired:
    "保存期間を過ぎたため、本文を消去しました。ステータス・トークン数・処理の結果は残っています。",
  file_missing:
    "保存した記録はありますが、ファイルが見つからないか、内容が保存時と一致しません。",
  not_kept:
    "未保存です。応答は受け取りましたが、ファイルを保存できませんでした。Gatewayが変換した結果は「Gatewayの変換後」で確認できます。",
  success_not_stored:
    "未保存です。成功した文字起こしの生レスポンスを保存する前のリクエストか、応答が渡されませんでした。Gatewayが変換した結果は「Gatewayの変換後」で確認できます。",
  not_recorded:
    "未保存です。この内容の記録を始める前のリクエストか、記録がありません。",
  too_large: "未保存です。応答が記録できる大きさを超えていました。",
  refused_by_gateway:
    "ありません。Gatewayが応答を利用不能と判定したため、変換していません。",
  no_answer: "ありません。提供元から応答がありませんでした。",
  error_body_not_stored:
    "未保存です。提供元が2xx以外で返したエラーの本文は保存していません。",
  only_adopted_result_stored:
    "未保存です。変換後の応答そのものは残していません。採用した結果は、処理履歴の「文字起こしの比較」で確認できます。",
  nothing_removed:
    "ありません。異常反復も途中終了も検出しなかったか、検出を始める前のリクエストです。",
  no_text_in_answer: "この応答からは文章を取り出せませんでした。",
};

export const textBasis: Record<string, string> = {
  raw_answer: "提供元の生レスポンスから取り出した文章です。",
  gateway_pieces: "Gatewayが取り出した語をつないだ文章です。",
};

export const recoveryStatuses: Record<string, string> = {
  complete: "影響なし",
  partial: "使える部分だけを採用",
  missing: "使える文字起こしなし",
};
export const missingTranscriptReasons: Record<string, string> = {
  repetition: "異常反復",
  provider_incomplete: "応答の途中終了",
};
export const repetitionReasons: Record<string, string> = {
  short_words: "発話としてあり得ないほど短い語",
  too_many_words_per_second: "短い時間への語の集中",
  more_words_than_audio: "音声の長さに収まらない語数",
};
