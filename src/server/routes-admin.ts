import type { RinD1Database } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requirePermission } from "@openrin/server/auth";
import { AppError, validateJson } from "@openrin/server/errors";
import { registerGuestbookServerErrors } from "../i18n/errors.ts";
import {
  ADMIN_PAGE_SIZE,
  type GuestbookStatusFilter,
  type ModerateGuestbookMessageInput,
  ModerateGuestbookMessageSchema,
  type UpdateGuestbookSettingsInput,
  UpdateGuestbookSettingsSchema,
} from "../lib/types.ts";
import { ensureGuestbookTables, withGuestbookSchema } from "../migrations.ts";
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

export function createGuestbookAdminRoutes(getDb: () => RinD1Database) {
  registerGuestbookServerErrors();
  const app = new Router<ServerEnv>();
  app.use("*", requirePermission("site:manage"));

  app.get("/messages", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const page = Number(c.req.query("page") ?? "1") || 1;
    const pageSize = Number(c.req.query("pageSize") ?? String(ADMIN_PAGE_SIZE)) || ADMIN_PAGE_SIZE;
    const rawStatus = c.req.query("status");
    const status: GuestbookStatusFilter =
      rawStatus === "approved" || rawStatus === "pending" ? rawStatus : "all";
    const result = await withGuestbookSchema(db, () =>
      listAdminMessages(db, { page, pageSize, status }),
    );
    return c.json(result);
  });

  app.patch(
    "/messages/:id",
    validateJson(ModerateGuestbookMessageSchema, "guestbook.invalidPayload"),
    async (c) => {
      const db = c.get("rawDb") ?? getDb();
      await ensureGuestbookTables(db);
      const id = parseMessageId(c.req.param("id"));
      const input = c.req.valid<ModerateGuestbookMessageInput>("json");

      const updated = await moderateMessage(db, id, input.action, input.reply);
      if (!updated) {
        throw new AppError("NOT_FOUND", 404, "guestbook.messageNotFound");
      }
      return c.json({ item: updated });
    },
  );

  app.delete("/messages/:id", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    await ensureGuestbookTables(db);
    const id = parseMessageId(c.req.param("id"));
    const deleted = await deleteMessage(db, id);
    if (!deleted) {
      throw new AppError("NOT_FOUND", 404, "guestbook.messageNotFound");
    }
    return c.json({ ok: true });
  });

  app.get("/settings", async (c) => {
    const db = c.get("rawDb") ?? getDb();
    const settings = await withGuestbookSchema(db, () => getGuestbookSettings(db));
    return c.json({ settings });
  });

  app.put(
    "/settings",
    validateJson(UpdateGuestbookSettingsSchema, "guestbook.invalidPayload"),
    async (c) => {
      const db = c.get("rawDb") ?? getDb();
      await ensureGuestbookTables(db);
      const input = c.req.valid<UpdateGuestbookSettingsInput>("json");
      const settings = await updateGuestbookSettings(db, input);
      return c.json({ settings });
    },
  );

  return app;
}
