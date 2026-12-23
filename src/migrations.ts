import type { RinD1Database } from "@openrin/contracts";
import type { PluginMigration } from "@openrin/plugin-kernel/server";

const INIT_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS guestbook_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_name TEXT NOT NULL,
  author_email TEXT NOT NULL DEFAULT '',
  author_url TEXT NOT NULL DEFAULT '',
  mood TEXT NOT NULL DEFAULT 'sparkle',
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'approved',
  is_pinned INTEGER NOT NULL DEFAULT 0,
  owner_reply TEXT NOT NULL DEFAULT '',
  replied_at TEXT,
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
)`,
  `CREATE TABLE IF NOT EXISTS guestbook_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`,
  `CREATE INDEX IF NOT EXISTS idx_guestbook_messages_status_pin_created ON guestbook_messages (status, is_pinned DESC, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_guestbook_messages_pin_created ON guestbook_messages (is_pinned DESC, created_at DESC)`,
] as const;

export const GUESTBOOK_OWNED_TABLES = ["guestbook_messages", "guestbook_settings"] as const;

export const GUESTBOOK_MIGRATIONS: readonly PluginMigration[] = [
  {
    name: "0001_init_guestbook",
    ownedTables: GUESTBOOK_OWNED_TABLES,
    sql: `${INIT_STATEMENTS.join(";\n")};`,
  },
];

const ensuredDbs = new WeakSet<object>();
const inFlightEnsures = new WeakMap<object, Promise<void>>();

async function runEnsure(db: RinD1Database): Promise<void> {
  if (typeof db.batch === "function") {
    await db.batch(INIT_STATEMENTS.map((sql) => db.prepare(sql)));
  } else {
    for (const sql of INIT_STATEMENTS) {
      await db.prepare(sql).run();
    }
  }
  ensuredDbs.add(db);
}

export async function ensureGuestbookTables(db: RinD1Database): Promise<void> {
  if (ensuredDbs.has(db)) return;
  const existing = inFlightEnsures.get(db);
  if (existing) return existing;
  const task = runEnsure(db).finally(() => {
    inFlightEnsures.delete(db);
  });
  inFlightEnsures.set(db, task);
  return task;
}

export function isMissingGuestbookSchemaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /no such (?:table|column)/i.test(msg);
}

export async function withGuestbookSchema<T>(db: RinD1Database, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingGuestbookSchemaError(err)) throw err;
    await ensureGuestbookTables(db);
    return fn();
  }
}

export default GUESTBOOK_MIGRATIONS;
