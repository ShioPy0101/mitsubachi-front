const actionLabels: Record<string, string> = {
  "audit_log.index": "操作履歴を閲覧",
  "audit_log.show": "操作履歴の詳細を閲覧",
  "ai_request.content_viewed": "AIリクエストの内容を閲覧",
  "ai_request.content_downloaded": "AIリクエストの内容をダウンロード",
  "ai_job.transcripts_viewed": "AI処理の文字起こしを閲覧",
  "organization.created": "組織を作成",
  "organization.signup_link_created": "セルフサービス招待リンクを発行",
  "organization.signup_link_remaining_uses_changed":
    "セルフサービス招待リンクの残り回数を変更",
  "organization.signup_link_revoked": "セルフサービス招待リンクを無効化",
  "organization.settings_updated": "組織設定を更新",
  "organization.upload_policy_updated": "アップロードポリシーを更新",
  "organization.naming_examples_updated": "素材の命名の設定を更新",
  "organization.membership_created": "メンバーが参加",
  "organization.membership_updated": "所属設定を更新",
  "user.profile_updated": "ユーザー情報を更新",
  "user.discord_account_link_requested": "Discordアカウントの連携を申請",
  "user.discord_account_linked": "Discordアカウントを連携",
  "user.discord_account_unlinked": "Discordアカウントの連携を解除",
  "user.discord_account_link_failed": "Discordアカウントの連携を開始できず",
  "user.discord_account_unlink_failed": "Discordアカウントの連携を解除できず",
  "user.suspended": "ユーザーを停止",
  "user.unsuspended": "ユーザーの停止を解除",
  "drive_item.created": "ファイルを作成",
  "drive_item.updated": "ファイルを更新",
  "drive_item.moved": "ファイルを移動",
  "drive_item.deleted": "ゴミ箱へ移動",
  "drive_item.restored": "ファイルを復元",
  "drive_item.purged": "ファイルを完全削除",
  "drive_item.bulk_moved": "ファイルを一括移動",
  "drive_item.bulk_deleted": "ゴミ箱へ一括移動",
  "drive_item.bulk_restored": "ファイルを一括復元",
  "drive_item.bulk_purged": "ファイルを一括で完全削除",
  "drive_item.replaced_from_trash": "ゴミ箱からファイルを復元して置換",
  "drive_item.tags_updated": "ファイルのタグを変更",
  "tag.updated": "タグ名を変更",
  "tag.deleted": "タグを削除",
  "external_share.created": "外部共有を作成",
  "external_share.updated": "外部共有を更新",
  "external_share.revoked": "外部共有を取り消し",
  "external_share.opened": "外部共有を閲覧",
  "external_share.folder_opened": "外部共有フォルダを閲覧",
  "organization.create": "組織を作成",
  "organization.update": "Organization設定を変更",
  "organization_invite.create": "招待コードを発行",
  "user.update": "ユーザー情報を更新",
  "user.role_change": "ユーザー権限を変更",
  "user.suspend": "ユーザーを停止",
  "user.unsuspend": "ユーザーの停止を解除",
  "drive_item.delete": "ゴミ箱へ移動",
  "drive_item.restore": "ファイルを復元",
  "drive_item.create": "ファイルを作成",
  "drive_item.rename": "名前を変更",
  "drive_item.move": "移動",
  "drive_item.purge": "完全削除",
  "drive_item.download_folder": "フォルダをダウンロード",
  "drive_item.update": "ファイルを更新",
  "drive_item.bulk_delete": "ファイルを一括削除",
  "drive_item.bulk_restore": "ファイルを一括復元",
  "drive_item.bulk_move": "ファイルを一括移動",
  "drive_item.preview": "ファイルをプレビュー",
  "drive_item.download": "ファイルをダウンロード",
  "external_share.create": "外部共有を作成",
  "external_share.update": "外部共有を更新",
  "external_share.destroy": "外部共有を削除",
  "organization_membership.create": "Organizationメンバーを追加",
  "organization_membership.update": "Organizationメンバーを更新",
  "organization_membership.destroy": "Organizationメンバーを削除",
  "auth.login_link.create": "ログインリンクを発行",
  "auth.registration_link.create": "登録リンクを発行",
  "auth.login": "ログイン",
  "auth.discord_request_failed": "Discordでの認証を開始できず",
  "auth.discord_verification_failed": "Discordでの認証に失敗",
  "auth.verify": "ログイン認証",
  "auth.failure": "ログイン失敗",
  "authorization.denied": "アクセス拒否",
};

const targetLabels: Record<string, string> = {
  User: "ユーザー",
  Organization: "組織",
  DriveItem: "ファイル",
  Tag: "タグ",
  OrganizationInvite: "招待コード",
  OrganizationSignupLink: "セルフサービス招待リンク",
};

const outcomeLabels: Record<string, string> = {
  success: "成功",
  failure: "失敗",
  denied: "拒否",
};

export function formatAuditAction(action: string) {
  return actionLabels[action] ?? action;
}

export function formatAuditTargetType(targetType?: string | null) {
  if (!targetType) return "—";
  return targetLabels[targetType] ?? targetType;
}

export function formatAuditOutcome(outcome: string) {
  return outcomeLabels[outcome] ?? outcome;
}

export function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ja-JP", {
    dateStyle: "long",
    timeStyle: "medium",
    timeZone: "Asia/Tokyo",
  }).format(date);
}

export function formatCompactDateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Tokyo",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}/${get("month")}/${get("day")} ${get("hour")}:${get(
    "minute",
  )}:${get("second")}`;
}
