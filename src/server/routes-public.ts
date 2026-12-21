import type { RinD1Database } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { setCacheScope, skipD1Bookmark } from "@openrin/server/cache-scope";
import { AppError, validateJson } from "@openrin/server/errors";
import { rateLimit } from "@openrin/server/rate-limit";
import { registerGuestbookServerErrors } from "../i18n/errors.ts";
import { BoundedCooldownLimiter } from "../lib/cooldown.ts";
import {
  type CreateGuestbookMessageInput,
  CreateGuestbookMessageSchema,
  GUESTBOOK_CACHE_SCOPE,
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
import { ensureGuestbookTables } from "../migrations.ts";
import { createMessage, getGuestbookSettings, listPublicMessages } from "./repository.ts";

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
    await ensureGuestbookTables(db);
    const page = parsePositiveInt(c.req.query("page"), 1);
    const requestedSize = parsePositiveInt(c.req.query("pageSize"), PUBLIC_PAGE_SIZE);
    const pageSize = Math.min(MAX_PUBLIC_PAGE_SIZE, requestedSize);

    const result = await listPublicMessages(db, { page, pageSize });
    c.header("Cache-Control", "public, max-age=30, s-maxage=60");
    return c.json(result);
  });

  app.post(
    "/messages",
    rateLimit({ scope: "guestbook:post", limit: 10, windowSec: 60, skipAdmin: true }),
    validateJson(CreateGuestbookMessageSchema, "guestbook.invalidPayload"),
    async (c) => {
      const db = c.get("rawDb") ?? getDb();
      await ensureGuestbookTables(db);
      const input = c.req.valid<CreateGuestbookMessageInput>("json");

      if (!isValidOptionalHttpUrl(input.authorUrl)) {
        throw new AppError("BAD_REQUEST", 400, "guestbook.invalidUrl");
      }

      const settings = await getGuestbookSettings(db);
      const ip = extractClientIp(c.req.raw.headers);
      const ipHash = await computeIpHash(ip);

      const user = c.get("user") as { role?: string } | null | undefined;
      const isAdmin = user?.role === "admin";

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
          setCacheScope(c, "none");
          skipD1Bookmark(c);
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
      const created = await createMessage(db, {
        authorName: input.authorName.trim(),
        authorEmail: (input.authorEmail ?? "").trim().toLowerCase(),
        authorUrl: sanitizeHttpUrl(input.authorUrl),
        mood: normalizeMood(input.mood),
        content: input.content.trim(),
        status,
        ipHash,
      });

      if (!isAdmin && settings.cooldownSeconds > 0) {
        limiter.record(ipHash, settings.cooldownSeconds);
      }

      if (created.status === "approved") {
        setCacheScope(c, GUESTBOOK_CACHE_SCOPE);
      } else {
        setCacheScope(c, "none");
        skipD1Bookmark(c);
      }

      c.header("Cache-Control", "no-store");
      return c.json(
        {
          item: created.item,
          status: created.status,
        },
        201,
      );
    },
  );

  return app;
}
