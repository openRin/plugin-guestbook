import type { McpToolDefinition } from "@openrin/plugin-kernel/server";
import {
  ADMIN_PAGE_SIZE,
  GUESTBOOK_CACHE_SCOPE,
  type GuestbookModerateAction,
  type GuestbookStatusFilter,
} from "../lib/types.ts";
import { ensureGuestbookTables, isMissingGuestbookSchemaError } from "../migrations.ts";
import { listAdminMessages, moderateMessage } from "./repository.ts";

const MODERATION_ACTIONS: readonly GuestbookModerateAction[] = [
  "approve",
  "reject",
  "pin",
  "unpin",
];

export const GUESTBOOK_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "list_guestbook_messages",
    description: "List guestbook messages with optional status filter and pagination.",
    inputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["all", "approved", "pending"],
          description: "Filter messages by moderation status (default all)",
        },
        page: {
          type: "number",
          description: "1-based page number (default 1)",
        },
        pageSize: {
          type: "number",
          description: "Items per page (1-50, default 20)",
        },
      },
    },
    mutating: false,
    anyPermissions: ["site:manage"],
    async execute(args, ctx) {
      const db = ctx.rawDb ?? ctx.db;
      if (!db) {
        return { data: { error: "Database unavailable" }, isError: true };
      }
      const rawStatus = typeof args.status === "string" ? args.status : "all";
      const status: GuestbookStatusFilter =
        rawStatus === "approved" || rawStatus === "pending" ? rawStatus : "all";
      const rawPage = Number(args.page ?? 1);
      const rawPageSize = Number(args.pageSize ?? ADMIN_PAGE_SIZE);
      const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
      const pageSize =
        Number.isFinite(rawPageSize) && rawPageSize > 0
          ? Math.min(50, Math.floor(rawPageSize))
          : ADMIN_PAGE_SIZE;
      let result: Awaited<ReturnType<typeof listAdminMessages>>;
      try {
        result = await listAdminMessages(db, { status, page, pageSize });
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
      return { data: result };
    },
  },
  {
    name: "moderate_guestbook_message",
    description: "Approve, reject (unapprove), pin, or unpin a guestbook message.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "number",
          description: "Guestbook message ID",
        },
        action: {
          type: "string",
          enum: [...MODERATION_ACTIONS],
          description: "Moderation action to apply",
        },
      },
      required: ["id", "action"],
    },
    mutating: true,
    anyPermissions: ["site:manage"],
    async execute(args, ctx) {
      const db = ctx.rawDb ?? ctx.db;
      if (!db) {
        return { data: { error: "Database unavailable" }, isError: true };
      }
      const id = Number(args.id);
      const action = String(args.action ?? "") as GuestbookModerateAction;
      if (!Number.isInteger(id) || id <= 0 || !MODERATION_ACTIONS.includes(action)) {
        return { data: { error: "Invalid id or action" }, isError: true };
      }
      await ensureGuestbookTables(db);
      const updated = await moderateMessage(db, id, action);
      if (!updated) {
        return { data: { error: "Message not found" }, isError: true };
      }
      return {
        data: { item: updated },
        mutated: true,
        cacheScope: GUESTBOOK_CACHE_SCOPE,
      };
    },
  },
  {
    name: "reply_guestbook_message",
    description: "Add, update, or clear the owner reply on a guestbook message.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "number",
          description: "Guestbook message ID",
        },
        reply: {
          type: "string",
          description: "Owner reply text (max 500 chars; empty string clears reply)",
        },
      },
      required: ["id", "reply"],
    },
    mutating: true,
    anyPermissions: ["site:manage"],
    async execute(args, ctx) {
      const db = ctx.rawDb ?? ctx.db;
      if (!db) {
        return { data: { error: "Database unavailable" }, isError: true };
      }
      const id = Number(args.id);
      if (!Number.isInteger(id) || id <= 0 || typeof args.reply !== "string") {
        return { data: { error: "Invalid id or reply" }, isError: true };
      }
      const reply = args.reply.trim();
      if (reply.length > 500) {
        return { data: { error: "Reply exceeds 500 characters" }, isError: true };
      }
      await ensureGuestbookTables(db);
      const updated = await moderateMessage(db, id, "reply", reply);
      if (!updated) {
        return { data: { error: "Message not found" }, isError: true };
      }
      return {
        data: { item: updated },
        mutated: true,
        cacheScope: GUESTBOOK_CACHE_SCOPE,
      };
    },
  },
];
