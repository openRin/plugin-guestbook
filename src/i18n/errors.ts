import type { SupportedLocale } from "@openrin/contracts/lite";
import type { AssertExactFlatKeys } from "@openrin/i18n";
import { registerServerErrors } from "@openrin/i18n/errors";

const ERRORS_EN = {
  "guestbook.invalidPayload": "Invalid guestbook message payload",
  "guestbook.invalidUrl": "Website URL must start with http:// or https://",
  "guestbook.invalidId": "Invalid message ID",
  "guestbook.messageNotFound": "Guestbook message not found",
  "guestbook.cooldownActive": "Please wait a moment before posting another note",
  "guestbook.invalidReply": "Reply text cannot be empty",
  "guestbook.writeUnavailable": "Guestbook submissions are temporarily unavailable",
} as const;

export type GuestbookServerErrorKey = keyof typeof ERRORS_EN;

const ERRORS_ZH_CN = {
  "guestbook.invalidPayload": "留言参数无效",
  "guestbook.invalidUrl": "网站链接必须以 http:// 或 https:// 开头",
  "guestbook.invalidId": "无效的留言 ID",
  "guestbook.messageNotFound": "未找到该留言",
  "guestbook.cooldownActive": "发送太频繁，请稍后再试",
  "guestbook.invalidReply": "回复内容不能为空",
  "guestbook.writeUnavailable": "当前数据库写入受限，暂时无法提交留言，请稍后再试",
} as const;

const ERRORS_ZH_TW = {
  "guestbook.invalidPayload": "留言參數無效",
  "guestbook.invalidUrl": "網站連結必須以 http:// 或 https:// 開頭",
  "guestbook.invalidId": "無效的留言 ID",
  "guestbook.messageNotFound": "找不到該留言",
  "guestbook.cooldownActive": "發送過於頻繁，請稍後再試",
  "guestbook.invalidReply": "回覆內容不能為空",
  "guestbook.writeUnavailable": "目前資料庫寫入受限，暫時無法送出留言，請稍後再試",
} as const;

const ERRORS_JA = {
  "guestbook.invalidPayload": "ゲストブックの入力が無効です",
  "guestbook.invalidUrl": "サイト URL は http:// または https:// で始まる必要があります",
  "guestbook.invalidId": "無効なメッセージ ID です",
  "guestbook.messageNotFound": "メッセージが見つかりません",
  "guestbook.cooldownActive": "連続投稿はできません。しばらく待ってから再試行してください",
  "guestbook.invalidReply": "返信内容を入力してください",
  "guestbook.writeUnavailable": "データベースの書き込み制限により、現在メッセージを投稿できません",
} as const;

type _AssertZhCn = AssertExactFlatKeys<typeof ERRORS_EN, typeof ERRORS_ZH_CN>;
type _AssertZhTw = AssertExactFlatKeys<typeof ERRORS_EN, typeof ERRORS_ZH_TW>;
type _AssertJa = AssertExactFlatKeys<typeof ERRORS_EN, typeof ERRORS_JA>;
export type _GuestbookErrorParity = [_AssertZhCn, _AssertZhTw, _AssertJa];

declare module "@openrin/i18n" {
  interface ServerErrorKeyRegistry extends Record<GuestbookServerErrorKey, true> {}
}

export const GUESTBOOK_SERVER_ERRORS: Record<
  SupportedLocale,
  Record<GuestbookServerErrorKey, string>
> = {
  en: ERRORS_EN,
  "zh-CN": ERRORS_ZH_CN,
  "zh-TW": ERRORS_ZH_TW,
  ja: ERRORS_JA,
};

let registered = false;

export function registerGuestbookServerErrors(): void {
  if (registered) return;
  registered = true;
  registerServerErrors("en", ERRORS_EN);
  registerServerErrors("zh-CN", ERRORS_ZH_CN);
  registerServerErrors("zh-TW", ERRORS_ZH_TW);
  registerServerErrors("ja", ERRORS_JA);
}
