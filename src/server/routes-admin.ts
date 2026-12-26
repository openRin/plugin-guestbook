import type { RinD1Database } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requirePermission } from "@openrin/server/auth";
import { skipD1Bookmark } from "@openrin/server/d1-session";
import { AppError, isD1ReadOnlyOrQuotaError, validateJson } from "@openrin/server/errors";
import { registerGuestbookServerErrors } from "../i18n/errors.ts";
import {
  ADMIN_PAGE_SIZE,
  DEFAULT_GUESTBOOK_SETTINGS,
  type GuestbookStatusFilter,
  MAX_ADMIN_PAGE_SIZE,
  type ModerateGuestbookMessageInput,
  ModerateGuestbookMessageSchema,
  type UpdateGuestbookSettingsInput,
  UpdateGuestbookSettingsSchema,
} from "../lib/types.ts";
import { ensureGuestbookTables, isMissingGuestbookSchemaError } from "../migrations.ts";
import {
  deleteMessage,
  getGuestbookSettings,
  listAdminMessages,
  moderateMessage,
  updateGuestbookSettings,
} from "./repository.ts";

function parseMessageId(raw: string | undefined): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError("BAD_REQUEST", 400, "guestbook.invalidId");
  }
  return num;
}

function handleAdminWriteError(
  c: {
    header: (name: string, value: string) => void;
    json: (data: unknown, status: 503) => Response;
  },
  err: unknown,
  routeLabel: string,
): Response {
  if (err instanceof AppError || !isD1ReadOnlyOrQuotaError(err)) {
    throw err;
  }
  console.warn(`[guestbook] D1 write unavailable; rejecting ${routeLabel} with 503:`, err);
  c.header("Cache-Control", "no-store");
  c.header("X-Rin-Degraded", "d1-write-quota");
  skipD1Bookmark(c);
  return c.json(
    {
      error: "SERVICE_UNAVAILABLE",
      code: "guestbook.writeUnavailable",
      message: "Guestbook updates are temporarily unavailable",
      degraded: true,
    },
    503,
  );
}

export function createGuestbookAdminRoutes(getDb: () => RinD1Database) {
  registerGuestbookServerErrors();
  const app = new Router<ServerEnv>();
  app.use("*", requirePermission("site:manage"));

  app.get("/messages", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const page = Number(c.req.query("page") ?? "1") || 1;
    const rawPageSize =
      Number(c.req.query("pageSize") ?? String(ADMIN_PAGE_SIZE)) || ADMIN_PAGE_SIZE;
    const pageSize = Math.min(MAX_ADMIN_PAGE_SIZE, Math.max(1, Math.floor(rawPageSize)));
    const rawStatus = c.req.query("status");
    const status: GuestbookStatusFilter =
      rawStatus === "approved" || rawStatus === "pending" ? rawStatus : "all";
    let result: Awaited<ReturnType<typeof listAdminMessages>>;
    try {
      result = await listAdminMessages(db, { page, pageSize, status });
    } catch (err) {
      if (!isMissingGuestbookSchemaError(err)) throw err;
      result = {
        items: [],
        total: 0,
        page: 1,
        pageSize,
        counts: { all: 0, approved: 0, pending: 0 },
      };
    }
    return c.json(result);
  });

  app.patch(
    "/messages/:id",
    validateJson(ModerateGuestbookMessageSchema, "guestbook.invalidPayload"),
    async (c) => {
      const db = c.get("rawDb") ?? getDb();
      const id = parseMessageId(c.req.param("id"));
      const input = c.req.valid<ModerateGuestbookMessageInput>("json");
      try {
        await ensureGuestbookTables(db);
        const updated = await moderateMessage(db, id, input.action, input.reply);
        if (!updated) {
          throw new AppError("NOT_FOUND", 404, "guestbook.messageNotFound");
        }
        return c.json({ item: updated });
      } catch (err) {
        return handleAdminWriteError(c, err, "PATCH /messages/:id");
      }
    },
  );

  app.delete("/messages/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const id = parseMessageId(c.req.param("id"));
    try {
      await ensureGuestbookTables(db);
      const deleted = await deleteMessage(db, id);
      if (!deleted) {
        throw new AppError("NOT_FOUND", 404, "guestbook.messageNotFound");
      }
      return c.json({ ok: true });
    } catch (err) {
      return handleAdminWriteError(c, err, "DELETE /messages/:id");
    }
  });

  app.get("/settings", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    let settings: Awaited<ReturnType<typeof getGuestbookSettings>>;
    try {
      settings = await getGuestbookSettings(db);
    } catch (err) {
      if (!isMissingGuestbookSchemaError(err)) throw err;
      settings = { ...DEFAULT_GUESTBOOK_SETTINGS };
    }
    return c.json({ settings });
  });

  app.put(
    "/settings",
    validateJson(UpdateGuestbookSettingsSchema, "guestbook.invalidPayload"),
    async (c) => {
      const db = c.get("rawDb") ?? getDb();
      const input = c.req.valid<UpdateGuestbookSettingsInput>("json");
      try {
        await ensureGuestbookTables(db);
        const settings = await updateGuestbookSettings(db, input);
        return c.json({ settings });
      } catch (err) {
        return handleAdminWriteError(c, err, "PUT /settings");
      }
    },
  );

  return app;
}
