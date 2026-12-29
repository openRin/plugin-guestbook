import type { SupportedLocale } from "@openrin/contracts/lite";
import { registerTranslations } from "@openrin/i18n";
import { normalizeLocaleTag } from "@openrin/i18n/routing";

export interface GuestbookPublicCopy {
  nav: string;
  title: string;
  countLabel: string;
  writeButton: string;
  danmakuOn: string;
  danmakuOff: string;
  danmakuAria: string;
  pinnedBadge: string;
  ownerReplyLabel: string;
  emptyTitle: string;
  emptyDesc: string;
  prevPage: string;
  nextPage: string;
  pageInfo: string;
  modalTitle: string;
  fieldName: string;
  fieldNamePlaceholder: string;
  fieldEmail: string;
  fieldEmailHint: string;
  fieldEmailPlaceholder: string;
  fieldUrl: string;
  fieldUrlPlaceholder: string;
  fieldMood: string;
  fieldContent: string;
  fieldContentPlaceholder: string;
  submitLabel: string;
  submittingLabel: string;
  cancelLabel: string;
  postedApproved: string;
  postedPending: string;
  submitError: string;
  turnstileRequired: string;
  cooldownToast: string;
}

const COPY_EN: GuestbookPublicCopy = {
  nav: "Guestbook",
  title: "Guestbook",
  countLabel: "{count} notes",
  writeButton: "Write a Note",
  danmakuOn: "Danmaku On",
  danmakuOff: "Danmaku Off",
  danmakuAria: "Toggle Danmaku strip",
  pinnedBadge: "Pinned",
  ownerReplyLabel: "Owner",
  emptyTitle: "No notes yet",
  emptyDesc: "Leave the first postcard on the wall.",
  prevPage: "Previous",
  nextPage: "Next",
  pageInfo: "Page {page} / {totalPages}",
  modalTitle: "Write a Note",
  fieldName: "Name",
  fieldNamePlaceholder: "Your nickname",
  fieldEmail: "Email (optional)",
  fieldEmailHint: "For Gravatar avatar only",
  fieldEmailPlaceholder: "you@example.com",
  fieldUrl: "Website (optional)",
  fieldUrlPlaceholder: "https://example.com",
  fieldMood: "Mood",
  fieldContent: "Message",
  fieldContentPlaceholder: "Say hello or leave a thought...",
  submitLabel: "Post Note",
  submittingLabel: "Posting...",
  cancelLabel: "Cancel",
  postedApproved: "Your note is now on the wall!",
  postedPending: "Thanks! Your note is awaiting moderation.",
  submitError: "Could not post your note. Please try again.",
  turnstileRequired: "Please complete the verification check first.",
  cooldownToast: "Please wait {seconds}s before posting again.",
};

const COPY_ZH_CN: GuestbookPublicCopy = {
  nav: "留言板",
  title: "留言板",
  countLabel: "{count} 条留言",
  writeButton: "写留言",
  danmakuOn: "弹幕已开",
  danmakuOff: "弹幕已关",
  danmakuAria: "切换弹幕条显示",
  pinnedBadge: "置顶",
  ownerReplyLabel: "站长回复",
  emptyTitle: "还没有留言",
  emptyDesc: "快来贴上第一张明信片吧。",
  prevPage: "上一页",
  nextPage: "下一页",
  pageInfo: "第 {page} / {totalPages} 页",
  modalTitle: "写一张留言",
  fieldName: "昵称",
  fieldNamePlaceholder: "你的称呼",
  fieldEmail: "邮箱（可选）",
  fieldEmailHint: "仅用于生成 Gravatar 头像",
  fieldEmailPlaceholder: "you@example.com",
  fieldUrl: "网站（可选）",
  fieldUrlPlaceholder: "https://example.com",
  fieldMood: "心情",
  fieldContent: "留言内容",
  fieldContentPlaceholder: "打个招呼，或者留下一句话…",
  submitLabel: "发送留言",
  submittingLabel: "发送中…",
  cancelLabel: "取消",
  postedApproved: "留言已上墙！",
  postedPending: "已收到留言，等待站长审核后展示。",
  submitError: "提交失败，请检查输入后重试。",
  turnstileRequired: "请先完成人机验证。",
  cooldownToast: "发送太频繁，请等待 {seconds} 秒后再试。",
};

const COPY_ZH_TW: GuestbookPublicCopy = {
  nav: "留言板",
  title: "留言板",
  countLabel: "{count} 則留言",
  writeButton: "寫留言",
  danmakuOn: "彈幕已開",
  danmakuOff: "彈幕已關",
  danmakuAria: "切換彈幕條顯示",
  pinnedBadge: "置頂",
  ownerReplyLabel: "站長回覆",
  emptyTitle: "還沒有留言",
  emptyDesc: "快來貼上第一張明信片吧。",
  prevPage: "上一頁",
  nextPage: "下一頁",
  pageInfo: "第 {page} / {totalPages} 頁",
  modalTitle: "寫一張留言",
  fieldName: "暱稱",
  fieldNamePlaceholder: "你的稱呼",
  fieldEmail: "信箱（可選）",
  fieldEmailHint: "僅用於產生 Gravatar 頭像",
  fieldEmailPlaceholder: "you@example.com",
  fieldUrl: "網站（可選）",
  fieldUrlPlaceholder: "https://example.com",
  fieldMood: "心情",
  fieldContent: "留言內容",
  fieldContentPlaceholder: "打個招呼，或者留下一句話…",
  submitLabel: "送出留言",
  submittingLabel: "送出中…",
  cancelLabel: "取消",
  postedApproved: "留言已上牆！",
  postedPending: "已收到留言，等待站長審核後顯示。",
  submitError: "送出失敗，請檢查輸入後重試。",
  turnstileRequired: "請先完成人機驗證。",
  cooldownToast: "發送過於頻繁，請等待 {seconds} 秒後再試。",
};

const COPY_JA: GuestbookPublicCopy = {
  nav: "ゲストブック",
  title: "ゲストブック",
  countLabel: "{count} 件",
  writeButton: "メッセージを書く",
  danmakuOn: "弾幕オン",
  danmakuOff: "弾幕オフ",
  danmakuAria: "弾幕ストリップを切り替え",
  pinnedBadge: "固定",
  ownerReplyLabel: "オーナー",
  emptyTitle: "まだメッセージがありません",
  emptyDesc: "最初のポストカードを残してみましょう。",
  prevPage: "前へ",
  nextPage: "次へ",
  pageInfo: "{page} / {totalPages} ページ",
  modalTitle: "メッセージを書く",
  fieldName: "名前",
  fieldNamePlaceholder: "ニックネーム",
  fieldEmail: "メール（任意）",
  fieldEmailHint: "Gravatar アバター用",
  fieldEmailPlaceholder: "you@example.com",
  fieldUrl: "サイト（任意）",
  fieldUrlPlaceholder: "https://example.com",
  fieldMood: "気分",
  fieldContent: "メッセージ",
  fieldContentPlaceholder: "ひとことどうぞ…",
  submitLabel: "送信",
  submittingLabel: "送信中…",
  cancelLabel: "キャンセル",
  postedApproved: "メッセージを公開しました！",
  postedPending: "ありがとうございます。承認後に表示されます。",
  submitError: "送信に失敗しました。内容を確認してください。",
  turnstileRequired: "先に認証を完了してください。",
  cooldownToast: "{seconds} 秒待ってから再試行してください。",
};

const COPY_BY_LOCALE: Readonly<Record<SupportedLocale, GuestbookPublicCopy>> = {
  en: COPY_EN,
  "zh-CN": COPY_ZH_CN,
  "zh-TW": COPY_ZH_TW,
  ja: COPY_JA,
};

export function getGuestbookCopy(locale?: string): GuestbookPublicCopy {
  const normalized = locale ? normalizeLocaleTag(locale) : null;
  if (normalized && normalized in COPY_BY_LOCALE) {
    return COPY_BY_LOCALE[normalized as SupportedLocale];
  }
  return COPY_ZH_CN;
}

const PUBLIC_NAV_EN = {
  nav: {
    guestbook: "Guestbook",
  },
} as const;

const PUBLIC_NAV_ZH_CN = {
  nav: {
    guestbook: "留言板",
  },
} as const;

const PUBLIC_NAV_ZH_TW = {
  nav: {
    guestbook: "留言板",
  },
} as const;

const PUBLIC_NAV_JA = {
  nav: {
    guestbook: "ゲストブック",
  },
} as const;

let publicI18nRegistered = false;

export function registerGuestbookPublicI18n(): void {
  if (publicI18nRegistered) return;
  publicI18nRegistered = true;
  registerTranslations("en", PUBLIC_NAV_EN);
  registerTranslations("zh-CN", PUBLIC_NAV_ZH_CN);
  registerTranslations("zh-TW", PUBLIC_NAV_ZH_TW);
  registerTranslations("ja", PUBLIC_NAV_JA);
}

export function getGuestbookNavLabel(locale?: string): string {
  return getGuestbookCopy(locale).nav;
}
