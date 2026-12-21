import { type InferOutput, v } from "@openrin/contracts";

export const GUESTBOOK_PLUGIN_ID = "guestbook";
export const GUESTBOOK_CACHE_SCOPE = "plugin:guestbook";
export const GUESTBOOK_SETTINGS_KEY = "config";

export const PUBLIC_PAGE_SIZE = 18;
export const MAX_PUBLIC_PAGE_SIZE = 50;
export const ADMIN_PAGE_SIZE = 20;
export const MAX_ADMIN_PAGE_SIZE = 50;
export const MAX_MIRROR_PAGES = 20;
export const DANMAKU_SAMPLE_SIZE = 12;

export const DEFAULT_COOLDOWN_SECONDS = 30;
export const MAX_COOLDOWN_SECONDS = 3600;
export const COOLDOWN_MAP_MAX_ENTRIES = 1000;

export const GUESTBOOK_MOOD_IDS = ["sparkle", "coffee", "leaf", "balloon", "idea"] as const;
export type GuestbookMood = (typeof GUESTBOOK_MOOD_IDS)[number];

export interface GuestbookMoodOption {
  readonly id: GuestbookMood;
  readonly emoji: string;
}

export const GUESTBOOK_MOODS: readonly GuestbookMoodOption[] = [
  { id: "sparkle", emoji: "✨" },
  { id: "coffee", emoji: "☕" },
  { id: "leaf", emoji: "🌿" },
  { id: "balloon", emoji: "🎈" },
  { id: "idea", emoji: "💡" },
] as const;

const MOOD_EMOJI_MAP: Readonly<Record<GuestbookMood, string>> = {
  sparkle: "✨",
  coffee: "☕",
  leaf: "🌿",
  balloon: "🎈",
  idea: "💡",
};

export function getMoodEmoji(mood: string): string {
  return MOOD_EMOJI_MAP[mood as GuestbookMood] ?? "✨";
}

export function normalizeMood(mood: string | undefined): GuestbookMood {
  if (mood && (GUESTBOOK_MOOD_IDS as readonly string[]).includes(mood)) {
    return mood as GuestbookMood;
  }
  return "sparkle";
}

export const GUESTBOOK_STATUSES = ["approved", "pending"] as const;
export type GuestbookStatus = (typeof GUESTBOOK_STATUSES)[number];
export type GuestbookStatusFilter = "all" | GuestbookStatus;

export const GUESTBOOK_MODERATE_ACTIONS = ["approve", "reject", "pin", "unpin", "reply"] as const;
export type GuestbookModerateAction = (typeof GUESTBOOK_MODERATE_ACTIONS)[number];

export interface GuestbookSettings {
  preModeration: boolean;
  danmakuEnabled: boolean;
  cooldownSeconds: number;
}

export const DEFAULT_GUESTBOOK_SETTINGS: GuestbookSettings = {
  preModeration: false,
  danmakuEnabled: true,
  cooldownSeconds: DEFAULT_COOLDOWN_SECONDS,
};

export interface GuestbookPublicMessageDTO {
  id: number;
  authorName: string;
  authorUrl: string;
  avatarUrl: string;
  mood: GuestbookMood;
  content: string;
  isPinned: boolean;
  ownerReply: string;
  repliedAt: string | null;
  createdAt: string;
}

export interface GuestbookAdminMessageDTO extends GuestbookPublicMessageDTO {
  hasEmail: boolean;
  status: GuestbookStatus;
}

export interface GuestbookStatusCounts {
  all: number;
  approved: number;
  pending: number;
}

export interface GuestbookPublicListResult {
  items: GuestbookPublicMessageDTO[];
  total: number;
  page: number;
  pageSize: number;
  danmakuEnabled: boolean;
}

export interface GuestbookAdminListResult {
  items: GuestbookAdminMessageDTO[];
  total: number;
  page: number;
  pageSize: number;
  counts: GuestbookStatusCounts;
}

export const CreateGuestbookMessageSchema = v.object({
  authorName: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(40)),
  authorEmail: v.optional(
    v.pipe(
      v.string(),
      v.trim(),
      v.maxLength(160),
      v.check(
        (val) =>
          val === "" ||
          /^[\w+-]+(?:\.[\w+-]+)*@[\da-zA-Z]+(?:[.-][\da-zA-Z]+)*\.[a-zA-Z]{2,}$/.test(val),
        "Invalid email",
      ),
    ),
  ),
  authorUrl: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(300))),
  mood: v.optional(v.picklist(GUESTBOOK_MOOD_IDS)),
  content: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(500)),
  turnstileToken: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(4096))),
});

export const ModerateGuestbookMessageSchema = v.object({
  action: v.picklist(GUESTBOOK_MODERATE_ACTIONS),
  reply: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(500))),
});

export const UpdateGuestbookSettingsSchema = v.object({
  preModeration: v.optional(v.boolean()),
  danmakuEnabled: v.optional(v.boolean()),
  cooldownSeconds: v.optional(
    v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(MAX_COOLDOWN_SECONDS)),
  ),
});

export type CreateGuestbookMessageInput = InferOutput<typeof CreateGuestbookMessageSchema>;
export type ModerateGuestbookMessageInput = InferOutput<typeof ModerateGuestbookMessageSchema>;
export type UpdateGuestbookSettingsInput = InferOutput<typeof UpdateGuestbookSettingsSchema>;

export function normalizeGuestbookSettings(raw: unknown): GuestbookSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_GUESTBOOK_SETTINGS };
  }
  const obj = raw as Partial<Record<keyof GuestbookSettings, unknown>>;
  const cooldownRaw = Number(obj.cooldownSeconds);
  const cooldownSeconds =
    Number.isFinite(cooldownRaw) && cooldownRaw >= 0
      ? Math.min(MAX_COOLDOWN_SECONDS, Math.floor(cooldownRaw))
      : DEFAULT_COOLDOWN_SECONDS;
  return {
    preModeration:
      typeof obj.preModeration === "boolean"
        ? obj.preModeration
        : DEFAULT_GUESTBOOK_SETTINGS.preModeration,
    danmakuEnabled:
      typeof obj.danmakuEnabled === "boolean"
        ? obj.danmakuEnabled
        : DEFAULT_GUESTBOOK_SETTINGS.danmakuEnabled,
    cooldownSeconds,
  };
}
