import type { RinD1Database } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { AppError, validateJson } from "@openrin/server/errors";
import { rateLimit } from "@openrin/server/rate-limit";
import { registerGuestbookServerErrors } from "../i18n/errors.ts";
import { BoundedCooldownLimiter } from "../lib/cooldown.ts";
import {
  type CreateGuestbookMessageInput,
  CreateGuestbookMessageSchema,
  MAX_PUBLIC_PAGE_SIZE,
  normalizeMood,
  PUBLIC_PAGE_SIZE,
} from "../lib/types.ts";
import {
  computeIpHash,
  extractClientIp,
  isValidOptionalHttpUrl,
  sanitizeHttpUrl,
} from "../lib/url-and-hash.ts";
import { withGuestbookSchema } from "../migrations.ts";
import { createMessage, getGuestbookSettings, listPublicMessages } from "./repository.ts";

const D1_QUOTA_ERROR_RE =
  /\bD1_ERROR\b.*(?:daily row (?:write|read) limit|exceeded.*(?:quota|limit)|storage limit|free tier)/i;
const D1_READONLY_ERROR_RE =
  /attempt to write a readonly database|SQLITE_READONLY|database is read-only|cannot write/i;

function isD1ReadOnlyOrQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return D1_QUOTA_ERROR_RE.test(msg) || D1_READONLY_ERROR_RE.test(msg);
}

export interface OptionalTurnstileService {
  verify(
    db: unknown,
    token: string | undefined,
    remoteIp: string | undefined,
    bypassForAdmin: boolean,
  ): Promise<void>;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : fallback;
}

export function createGuestbookPublicRoutes(
  getDb: () => RinD1Database,
  options?: {
    getTurnstile?: () => OptionalTurnstileService | undefined;
    cooldownLimiter?: BoundedCooldownLimiter;
  },
) {
  registerGuestbookServerErrors();
  const app = new Router<ServerEnv>();
  const limiter = options?.cooldownLimiter ?? new BoundedCooldownLimiter();

  app.get("/messages", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const page = parsePositiveInt(c.req.query("page"), 1);
    const requestedSize = parsePositiveInt(c.req.query("pageSize"), PUBLIC_PAGE_SIZE);
    const pageSize = Math.min(MAX_PUBLIC_PAGE_SIZE, requestedSize);

    const result = await withGuestbookSchema(db, () => listPublicMessages(db, { page, pageSize }));
    c.header("Cache-Control", "public, max-age=30, s-maxage=60");
    return c.json(result);
  });

  app.post(
    "/messages",
    rateLimit({ scope: "guestbook:post", limit: 10, windowSec: 60, skipAdmin: true }),
    validateJson(CreateGuestbookMessageSchema, "guestbook.invalidPayload"),
    async (c) => {
      const db = c.get("rawDb") ?? getDb();
      const input = c.req.valid<CreateGuestbookMessageInput>("json");

      if (!isValidOptionalHttpUrl(input.authorUrl)) {
        throw new AppError("BAD_REQUEST", 400, "guestbook.invalidUrl");
      }

      const ip = extractClientIp(c.req.raw.headers);
      const ipHash = await computeIpHash(ip);

      const user = c.get("user") as { role?: string } | null | undefined;
      const isAdmin = user?.role === "admin";

      try {
        const settings = await withGuestbookSchema(db, () => getGuestbookSettings(db));

        const turnstile = options?.getTurnstile?.();
        if (turnstile) {
          const drizzleDb = c.get("db") ?? db;
          await turnstile.verify(
            drizzleDb,
            input.turnstileToken,
            ip === "anon" ? undefined : ip,
            isAdmin,
          );
        }

        if (!isAdmin && settings.cooldownSeconds > 0) {
          const check = limiter.check(ipHash, settings.cooldownSeconds);
          if (!check.allowed) {
            c.header("Retry-After", String(check.retryAfterSeconds));
            c.header("X-Rin-Skip-D1-Bookmark", "1");
            return c.json(
              {
                error: "TOO_MANY_REQUESTS",
                code: "guestbook.cooldownActive",
                retryAfterSeconds: check.retryAfterSeconds,
              },
              429,
            );
          }
        }

        const status = settings.preModeration && !isAdmin ? "pending" : "approved";
        const created = await withGuestbookSchema(db, () =>
          createMessage(db, {
            authorName: input.authorName.trim(),
            authorEmail: (input.authorEmail ?? "").trim().toLowerCase(),
            authorUrl: sanitizeHttpUrl(input.authorUrl),
            mood: normalizeMood(input.mood),
            content: input.content.trim(),
            status,
            ipHash,
          }),
        );

        if (!isAdmin && settings.cooldownSeconds > 0) {
          limiter.record(ipHash, settings.cooldownSeconds);
        }

        if (created.status !== "approved") {
          c.header("X-Rin-Skip-D1-Bookmark", "1");
        }

        c.header("Cache-Control", "no-store");
        return c.json(
          {
            item: created.item,
            status: created.status,
          },
          201,
        );
      } catch (err) {
        if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) {
          throw err;
        }
        console.warn("[guestbook] D1 write unavailable; rejecting POST /messages with 503:", err);
        c.header("Cache-Control", "no-store");
        c.header("X-Rin-Degraded", "d1-write-quota");
        c.header("X-Rin-Skip-D1-Bookmark", "1");
        return c.json(
          {
            error: "SERVICE_UNAVAILABLE",
            code: "guestbook.writeUnavailable",
            message: "Guestbook submissions are temporarily unavailable",
            degraded: true,
          },
          503,
        );
      }
    },
  );

  return app;
}
