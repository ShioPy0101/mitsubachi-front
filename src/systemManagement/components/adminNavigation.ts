// AI処理を調べる画面。いま動いているもの、終わった処理、提供元への呼び出し、個々のイベントの順。
export const aiProcessingLinks = [
  { to: "/system-admin/ai-status", label: "AI処理状況" },
  { to: "/system-admin/ai-jobs", label: "AI処理履歴" },
  { to: "/system-admin/ai-requests", label: "AIリクエスト履歴" },
  { to: "/system-admin/ai-audit-logs", label: "AI監査ログ" },
];

export const monitoringLinks = [
  { to: "/system-admin/operation-logs", label: "操作履歴" },
  { to: "/system-admin/file-access-logs", label: "ファイルアクセス履歴" },
  { to: "/system-admin/system-events", label: "システムイベント" },
  { to: "/system-admin/upload-metrics", label: "アップロード統計" },
];
