import type { RinD1Database } from "@openrin/contracts";
import {
  ADMIN_PAGE_SIZE,
  DEFAULT_GUESTBOOK_SETTINGS,
  GUESTBOOK_SETTINGS_KEY,
  type GuestbookAdminListResult,
  type GuestbookAdminMessageDTO,
  type GuestbookModerateAction,
  type GuestbookMood,
  type GuestbookPublicListResult,
  type GuestbookPublicMessageDTO,
  type GuestbookSettings,
  type GuestbookStatus,
  type GuestbookStatusCounts,
  type GuestbookStatusFilter,
  MAX_ADMIN_PAGE_SIZE,
  MAX_PUBLIC_PAGE_SIZE,
  normalizeGuestbookSettings,
  normalizeMood,
  PUBLIC_PAGE_SIZE,
} from "../lib/types.ts";
import { buildGravatarUrl, sanitizeHttpUrl } from "../lib/url-and-hash.ts";

interface GuestbookRow {
  id: number;
  author_name: string;
  author_email: string;
  author_url: string;
  mood: string;
  content: string;
  status: string;
  is_pinned: number;
  owner_reply: string;
  replied_at: string | null;
  ip_hash?: string;
  created_at: string;
}

const PUBLIC_COLUMNS =
  "id, author_name, author_email, author_url, mood, content, status, is_pinned, owner_reply, replied_at, created_at";

async function toPublicDTO(row: GuestbookRow): Promise<GuestbookPublicMessageDTO> {
  return {
    id: Number(row.id),
    authorName: row.author_name,
    authorUrl: sanitizeHttpUrl(row.author_url),
    avatarUrl: await buildGravatarUrl(row.author_email),
    mood: normalizeMood(row.mood),
    content: row.content,
    isPinned: Number(row.is_pinned) === 1,
    ownerReply: row.owner_reply ?? "",
    repliedAt: row.replied_at ?? null,
    createdAt: row.created_at,
  };
}

async function toAdminDTO(row: GuestbookRow): Promise<GuestbookAdminMessageDTO> {
  const base = await toPublicDTO(row);
  return {
    ...base,
    hasEmail: Boolean(row.author_email?.trim()),
    status: row.status === "pending" ? "pending" : "approved",
  };
}

async function readGuestbookSettingsState(
  db: RinD1Database,
): Promise<{ settings: GuestbookSettings; isCorrupt: boolean }> {
  const row = await db
    .prepare("SELECT value_json FROM guestbook_settings WHERE key = ? LIMIT 1")
    .bind(GUESTBOOK_SETTINGS_KEY)
    .first<{ value_json?: string }>();
  if (!row?.value_json) {
    return { settings: { ...DEFAULT_GUESTBOOK_SETTINGS }, isCorrupt: false };
  }
  try {
    return { settings: normalizeGuestbookSettings(JSON.parse(row.value_json)), isCorrupt: false };
  } catch (err) {
    console.warn("[guestbook] Corrupt settings JSON; failing closed to pre-moderation:", err);
    return { settings: { ...DEFAULT_GUESTBOOK_SETTINGS, preModeration: true }, isCorrupt: true };
  }
}

export async function getGuestbookSettings(db: RinD1Database): Promise<GuestbookSettings> {
  const state = await readGuestbookSettingsState(db);
  return state.settings;
}

export async function updateGuestbookSettings(
  db: RinD1Database,
  patch: Partial<GuestbookSettings>,
): Promise<GuestbookSettings> {
  const state = await readGuestbookSettingsState(db);
  const current = state.settings;
  const next = normalizeGuestbookSettings({ ...current, ...patch });
  if (
    !state.isCorrupt &&
    next.preModeration === current.preModeration &&
    next.danmakuEnabled === current.danmakuEnabled &&
    next.cooldownSeconds === current.cooldownSeconds
  ) {
    return next;
  }
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO guestbook_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    )
    .bind(GUESTBOOK_SETTINGS_KEY, JSON.stringify(next), now)
    .run();
  return next;
}

export async function countApprovedMessages(db: RinD1Database): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS total FROM guestbook_messages WHERE status = 'approved'")
    .first<{ total?: number }>();
  return Number(row?.total ?? 0);
}

export async function listPublicMessages(
  db: RinD1Database,
  opts: { page?: number; pageSize?: number } = {},
): Promise<GuestbookPublicListResult> {
  const pageSize = Math.min(
    MAX_PUBLIC_PAGE_SIZE,
    Math.max(1, Math.floor(opts.pageSize ?? PUBLIC_PAGE_SIZE)),
  );
  const requestedPage = Math.max(1, Math.floor(opts.page ?? 1));
  const [total, settings] = await Promise.all([
    countApprovedMessages(db),
    getGuestbookSettings(db),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * pageSize;

  const res = await db
    .prepare(
      `SELECT ${PUBLIC_COLUMNS}
       FROM guestbook_messages
       WHERE status = 'approved'
       ORDER BY is_pinned DESC, created_at DESC, id DESC
       LIMIT ? OFFSET ?`,
    )
    .bind(pageSize, offset)
    .all<GuestbookRow>();

  const rows = res.results ?? [];
  const items = await Promise.all(rows.map(toPublicDTO));
  return {
    items,
    total,
    page,
    pageSize,
    danmakuEnabled: settings.danmakuEnabled,
  };
}

export async function getAdminStatusCounts(db: RinD1Database): Promise<GuestbookStatusCounts> {
  const res = await db
    .prepare("SELECT status, COUNT(*) AS cnt FROM guestbook_messages GROUP BY status")
    .all<{ status: string; cnt: number }>();
  let approved = 0;
  let pending = 0;
  for (const row of res.results ?? []) {
    if (row.status === "approved") approved = Number(row.cnt ?? 0);
    else if (row.status === "pending") pending = Number(row.cnt ?? 0);
  }
  return { all: approved + pending, approved, pending };
}

export async function listAdminMessages(
  db: RinD1Database,
  opts: { page?: number; pageSize?: number; status?: GuestbookStatusFilter } = {},
): Promise<GuestbookAdminListResult> {
  const pageSize = Math.min(
    MAX_ADMIN_PAGE_SIZE,
    Math.max(1, Math.floor(opts.pageSize ?? ADMIN_PAGE_SIZE)),
  );
  const requestedPage = Math.max(1, Math.floor(opts.page ?? 1));
  const status: GuestbookStatusFilter =
    opts.status === "approved" || opts.status === "pending" ? opts.status : "all";

  const counts = await getAdminStatusCounts(db);
  const total = status === "all" ? counts.all : counts[status];
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * pageSize;

  const whereClause = status === "all" ? "" : "WHERE status = ?";
  const sql = `SELECT ${PUBLIC_COLUMNS}
     FROM guestbook_messages
     ${whereClause}
     ORDER BY is_pinned DESC, created_at DESC, id DESC
     LIMIT ? OFFSET ?`;

  const stmt =
    status === "all"
      ? db.prepare(sql).bind(pageSize, offset)
      : db.prepare(sql).bind(status, pageSize, offset);

  const res = await stmt.all<GuestbookRow>();
  const items = await Promise.all((res.results ?? []).map(toAdminDTO));
  return { items, total, page, pageSize, counts };
}

export async function createMessage(
  db: RinD1Database,
  input: {
    authorName: string;
    authorEmail: string;
    authorUrl: string;
    mood: GuestbookMood;
    content: string;
    status: GuestbookStatus;
    ipHash: string;
  },
): Promise<{ item: GuestbookPublicMessageDTO; status: GuestbookStatus }> {
  const createdAt = new Date().toISOString();
  const res = await db
    .prepare(
      `INSERT INTO guestbook_messages
       (author_name, author_email, author_url, mood, content, status, is_pinned, owner_reply, replied_at, ip_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, '', NULL, ?, ?)
       RETURNING ${PUBLIC_COLUMNS}`,
    )
    .bind(
      input.authorName,
      input.authorEmail,
      input.authorUrl,
      input.mood,
      input.content,
      input.status,
      input.ipHash,
      createdAt,
    )
    .all<GuestbookRow>();

  const row = res.results?.[0];
  if (!row) {
    throw new Error("Failed to insert guestbook message");
  }
  return {
    item: await toPublicDTO(row),
    status: input.status,
  };
}

export async function moderateMessage(
  db: RinD1Database,
  id: number,
  action: GuestbookModerateAction,
  replyText?: string,
): Promise<GuestbookAdminMessageDTO | null> {
  const now = new Date().toISOString();
  let sql = "";
  let params: unknown[] = [];

  switch (action) {
    case "approve":
      sql = `UPDATE guestbook_messages SET status = 'approved' WHERE id = ? RETURNING ${PUBLIC_COLUMNS}`;
      params = [id];
      break;
    case "reject":
      sql = `UPDATE guestbook_messages SET status = 'pending' WHERE id = ? RETURNING ${PUBLIC_COLUMNS}`;
      params = [id];
      break;
    case "pin":
      sql = `UPDATE guestbook_messages SET is_pinned = 1 WHERE id = ? RETURNING ${PUBLIC_COLUMNS}`;
      params = [id];
      break;
    case "unpin":
      sql = `UPDATE guestbook_messages SET is_pinned = 0 WHERE id = ? RETURNING ${PUBLIC_COLUMNS}`;
      params = [id];
      break;
    case "reply": {
      const cleaned = replyText?.trim() ?? "";
      sql = `UPDATE guestbook_messages SET owner_reply = ?, replied_at = ? WHERE id = ? RETURNING ${PUBLIC_COLUMNS}`;
      params = [cleaned, cleaned ? now : null, id];
      break;
    }
  }

  const res = await db
    .prepare(sql)
    .bind(...params)
    .all<GuestbookRow>();
  const row = res.results?.[0];
  return row ? toAdminDTO(row) : null;
}

export async function deleteMessage(db: RinD1Database, id: number): Promise<boolean> {
  const res = (await db.prepare("DELETE FROM guestbook_messages WHERE id = ?").bind(id).run()) as {
    meta?: { changes?: number };
  };
  return Number(res.meta?.changes ?? 0) > 0;
}
