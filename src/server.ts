import { defineServerPlugin } from "@openrin/plugin-kernel/server";
import { registerGuestbookServerErrors } from "./i18n/errors.ts";
import { BoundedCooldownLimiter } from "./lib/cooldown.ts";
import { GUESTBOOK_PLUGIN_ID } from "./lib/types.ts";
import { GUESTBOOK_MIGRATIONS, GUESTBOOK_OWNED_TABLES } from "./migrations.ts";
import { GUESTBOOK_MCP_TOOLS } from "./server/mcp-tools.ts";
import { createGuestbookAdminRoutes } from "./server/routes-admin.ts";
import {
  createGuestbookPublicRoutes,
  type OptionalTurnstileService,
} from "./server/routes-public.ts";

registerGuestbookServerErrors();

export { GUESTBOOK_MIGRATIONS };

export const guestbookServerPlugin = defineServerPlugin({
  id: GUESTBOOK_PLUGIN_ID,
  name: "Guestbook & Danmaku Wall",
  version: "1.0.0",
  description:
    "Postcard guestbook wall with mood stickers, optional Danmaku strip, moderation, and owner replies",
  defaultEnabled: true,
  inject: { required: ["db", "router"], optional: ["mcp", "turnstile"] },
  migrations: GUESTBOOK_MIGRATIONS,
  ownedTables: GUESTBOOK_OWNED_TABLES,
  apply(ctx) {
    registerGuestbookServerErrors();
    const dbService = ctx.require("db");
    const router = ctx.require("router");
    const cooldownLimiter = new BoundedCooldownLimiter();

    let injectedTurnstileService: OptionalTurnstileService | undefined;

    if (typeof ctx.inject === "function") {
      ctx.inject(["turnstile"] as never, (tCtx) => {
        const svc = tCtx.require("turnstile" as never) as OptionalTurnstileService;
        injectedTurnstileService = svc;
        tCtx.onDispose(() => {
          if (injectedTurnstileService === svc) injectedTurnstileService = undefined;
        });
      });
    }

    const getTurnstile = (): OptionalTurnstileService | undefined => {
      if (typeof ctx.service === "function") {
        const live = ctx.service("turnstile") as OptionalTurnstileService | undefined;
        if (live !== undefined) return live;
      }
      return injectedTurnstileService;
    };

    const mcpService = typeof ctx.service === "function" ? ctx.service("mcp") : undefined;
    if (mcpService) {
      for (const tool of GUESTBOOK_MCP_TOOLS) {
        ctx.onDispose(mcpService.registerTool(tool));
      }
    } else if (typeof ctx.inject === "function") {
      ctx.inject(["mcp"], (mCtx) => {
        const mcp = mCtx.require("mcp");
        for (const tool of GUESTBOOK_MCP_TOOLS) {
          mCtx.onDispose(mcp.registerTool(tool));
        }
      });
    }

    ctx.onDispose(
      router.route("/v1/admin/guestbook", createGuestbookAdminRoutes(() => dbService.raw) as never),
    );
    ctx.onDispose(
      router.route(
        "/v1/guestbook",
        createGuestbookPublicRoutes(() => dbService.raw, {
          getTurnstile,
          cooldownLimiter,
        }) as never,
      ),
    );
  },
});

export default guestbookServerPlugin;
