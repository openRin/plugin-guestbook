import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RinD1Database, RinD1PreparedStatement } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import { renderNode } from "@openrin/jsx";
import { createKernel, normalizeInject } from "@openrin/plugin-kernel";
import type { ServerEnv } from "@openrin/server";
import { AppError } from "@openrin/server/errors";
import manifest from "../../rin.plugin.json" with { type: "json" };
import { guestbookAdminPlugin } from "../admin.ts";
import { GUESTBOOK_ADMIN_DICTIONARIES } from "../i18n/index.ts";
import { getGuestbookCopy } from "../i18n/public.ts";
import { openGuestbookComposer } from "../island-composer.ts";
import { createDanmakuEngine } from "../island-danmaku.ts";
import { BoundedCooldownLimiter } from "../lib/cooldown.ts";
import { buildMirrorPathsForLocales, matchGuestbookPath } from "../lib/paths.ts";
import {
  GUESTBOOK_CACHE_SCOPE,
  GUESTBOOK_MOOD_IDS,
  type GuestbookPublicMessageDTO,
  MAX_MIRROR_PAGES,
} from "../lib/types.ts";
import {
  buildGravatarUrl,
  isValidOptionalHttpUrl,
  sanitizeHttpUrl,
  sha256Hex,
} from "../lib/url-and-hash.ts";
import { ensureGuestbookTables, GUESTBOOK_MIGRATIONS, withGuestbookSchema } from "../migrations.ts";
import { GUESTBOOK_MCP_TOOLS } from "../server/mcp-tools.ts";
import {
  createMessage,
  deleteMessage,
  getGuestbookSettings,
  listAdminMessages,
  listPublicMessages,
  moderateMessage,
  updateGuestbookSettings,
} from "../server/repository.ts";
import { createGuestbookAdminRoutes } from "../server/routes-admin.ts";
import { createGuestbookPublicRoutes } from "../server/routes-public.ts";
import { guestbookServerPlugin } from "../server.ts";
import { renderGuestbookContent } from "../ssr/guestbook-view.tsx";
import {
  buildGuestbookMirrorPaths,
  guestbookSsrPlugin,
  type MirrorableSsrPageDefinition,
} from "../ssr.tsx";

const ROOT = join(import.meta.dir, "../..");

function createSqliteD1(): { db: RinD1Database; raw: Database } {
  const raw = new Database(":memory:");
  const makeStmt = (sql: string, params: unknown[] = []): RinD1PreparedStatement => {
    const stmt = {
      bind(...nextParams: unknown[]) {
        return makeStmt(sql, nextParams);
      },
      async first<T = Record<string, unknown>>() {
        const row = raw.query(sql).get(...(params as never[])) as T | null | undefined;
        return row ?? null;
      },
      async all<T = Record<string, unknown>>() {
        const results = raw.query(sql).all(...(params as never[])) as T[];
        return { results, success: true, meta: {} };
      },
      async run() {
        const prepared = raw.query(sql);
        if (/\bRETURNING\b/i.test(sql)) {
          const results = prepared.all(...(params as never[]));
          return { results, success: true, meta: { changes: results.length } };
        }
        const info = prepared.run(...(params as never[]));
        return { results: [], success: true, meta: { changes: info.changes } };
      },
    };
    return stmt as unknown as RinD1PreparedStatement;
  };
  const db = {
    prepare: (sql: string) => makeStmt(sql),
    async batch(statements: RinD1PreparedStatement[]) {
      const results = [];
      for (const s of statements) results.push(await s.all());
      return results;
    },
    async exec(sql: string) {
      raw.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as RinD1Database;
  return { db, raw };
}

function createFakeAdminApp(db: RinD1Database) {
  const root = new Router<ServerEnv>();
  root.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: err.code, code: err.messageKey }, err.status as 400);
    }
    return c.json({ error: String(err) }, 500);
  });
  root.use("*", async (c, next) => {
    c.set("rawDb", db as never);
    c.set("db", db as never);
    c.set("user", { id: 1, role: "admin", permissions: ["site:manage"] } as never);
    await next();
  });
  root.route(
    "/",
    createGuestbookAdminRoutes(() => db),
  );
  return {
    request: (path: string, init: RequestInit = {}) =>
      root.fetch(new Request(`http://localhost${path}`, init)),
  };
}

function createFakePublicApp(
  db: RinD1Database,
  opts?: Parameters<typeof createGuestbookPublicRoutes>[1],
) {
  const root = new Router<ServerEnv>();
  root.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: err.code, code: err.messageKey }, err.status as 400);
    }
    return c.json({ error: String(err) }, 500);
  });
  root.use("*", async (c, next) => {
    c.set("rawDb", db as never);
    c.set("db", db as never);
    const role = c.req.header("x-test-role");
    c.set("user", (role ? { id: 1, role } : null) as never);
    await next();
  });
  root.route(
    "/",
    createGuestbookPublicRoutes(() => db, opts),
  );
  return {
    async request(path: string, init: RequestInit = {}, userRole?: string) {
      const headers = new Headers(init.headers);
      if (userRole) headers.set("x-test-role", userRole);
      const res = await root.fetch(new Request(`http://localhost${path}`, { ...init, headers }));
      return { res };
    },
  };
}

describe("manifest, docs, and static guardrails", () => {
  test("manifest v2 declares routes, island, and services accurately", () => {
    expect(manifest.manifestVersion).toBe(2);
    expect(manifest.id).toBe("guestbook");
    expect(manifest.affectsPublicSite).toBe(true);
    expect(manifest.islands.guestbook).toBe("./src/island.ts");
    expect(manifest.serverCapabilities.routes).toEqual(["/v1/admin/guestbook", "/v1/guestbook"]);
    expect(manifest.serverCapabilities.publicReadRoutes).toEqual(["/v1/guestbook"]);
    expect(manifest.serverCapabilities.services).toEqual(["db", "router", "mcp"]);
    expect(manifest.serverCapabilities.requiresServices).toEqual(["turnstile"]);
    expect(Object.keys(manifest.i18n).sort()).toEqual(["en", "ja", "zh-CN", "zh-TW"]);
  });

  test("docs have exact H1 parity and zero forbidden strings", () => {
    const zh = readFileSync(join(ROOT, "docs/zh_CN/index.md"), "utf8");
    const en = readFileSync(join(ROOT, "docs/en_US/index.md"), "utf8");
    expect(zh.startsWith("# 留言板与弹幕墙\n")).toBe(true);
    expect(en.startsWith("# Guestbook & Danmaku Wall\n")).toBe(true);
    for (const content of [zh, en]) {
      expect(content).not.toMatch(/\b1\.0\.1-(?:alpha\d*|dev\.[0-9a-zA-Z.]+)/);
      expect(content).not.toMatch(/\bpeace\b/i);
    }
  });

  test("island has zero HTML injection sinks and styles ban left borders and bare @import", () => {
    const island = readFileSync(join(ROOT, "src/island.ts"), "utf8");
    const danmaku = readFileSync(join(ROOT, "src/island-danmaku.ts"), "utf8");
    const card = readFileSync(join(ROOT, "src/island-card.ts"), "utf8");
    const composer = readFileSync(join(ROOT, "src/island-composer.ts"), "utf8");
    for (const src of [island, danmaku, card, composer]) {
      expect(src).not.toMatch(/\b(innerHTML|outerHTML|insertAdjacentHTML)\b/);
    }
    const less = readFileSync(join(ROOT, "src/styles.less"), "utf8");
    expect(less).not.toMatch(/border-left|border-inline-start/i);
    expect(less).not.toMatch(/@import\s+["']@openrin\/ui\/styles\//);
    expect(less).toMatch(/grid-template-columns:\s*1fr auto 1fr/);
    expect(less).toMatch(/prefers-reduced-motion:\s*reduce/);
    expect(less).not.toContain("rin-gb-danmaku-track");
    expect(less).not.toContain("rin-gb-danmaku-pill");
    expect(less).not.toContain("rin-gb-marquee");
    expect(less).toContain(".rin-gb-danmaku-stage");
    expect(less).toContain(".rin-gb-danmaku-bullet");
    expect(less).toContain("@keyframes rin-gb-fly");
    expect(less).toContain("grid-template-rows: subgrid");
    expect(less).toContain(".rin-gb-field-hint");
    expect(less).toMatch(/\.rin-gb-toggle-btn,\s*\.rin-gb-write-btn[\s\S]*?:focus-visible/);
    expect(less).toMatch(/\.rin-gb-author-link[\s\S]*?:focus-visible/);
    expect(less).toMatch(/\.rin-gb-page-link[\s\S]*?:focus-visible/);
    expect(less).toMatch(/\.rin-gb-mood-btn[\s\S]*?:focus-visible/);
    expect(less).toMatch(/\.rin-gb-btn-secondary,\s*\.rin-gb-btn-primary[\s\S]*?:focus-visible/);
    expect(less).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.rin-gb-toggle-btn,[\s\S]*?\.rin-gb-write-btn,[\s\S]*?\.rin-gb-card,[\s\S]*?\[data-gb-loading="true"\] \[data-gb-list\][\s\S]*?transition:\s*none/,
    );

    const vue = readFileSync(join(ROOT, "src/admin/GuestbookPage.vue"), "utf8");
    const row = readFileSync(join(ROOT, "src/admin/GuestbookRow.vue"), "utf8");
    expect(vue).toContain('layout="list-card"');
    expect(row).toMatch(/\.gb-admin-link[\s\S]*?:focus-visible/);
    expect(row).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.gb-admin-row[\s\S]*?transition:\s*none/,
    );
    for (const src of [vue, row]) {
      expect(src).not.toMatch(/border-left|border-inline-start/i);
      expect(src).not.toMatch(/tone=["']info["']/);
    }
  });

  test("4-locale admin dictionaries share exact top-level and nested keys", () => {
    const enKeys = Object.keys(GUESTBOOK_ADMIN_DICTIONARIES.en.guestbook).sort();
    expect(enKeys).not.toContain("statusApproved");
    for (const loc of ["zh-CN", "zh-TW", "ja"] as const) {
      expect(Object.keys(GUESTBOOK_ADMIN_DICTIONARIES[loc].guestbook).sort()).toEqual(enKeys);
    }
  });

  test("4-locale public copy keeps fieldEmail concise and moves Gravatar note to fieldEmailHint", () => {
    const enKeys = Object.keys(getGuestbookCopy("en")).sort();
    for (const loc of ["en", "zh-CN", "zh-TW", "ja"] as const) {
      const copy = getGuestbookCopy(loc);
      expect(Object.keys(copy).sort()).toEqual(enKeys);
      expect(copy.fieldEmail).not.toContain("Gravatar");
      expect(copy.fieldEmailHint).toContain("Gravatar");
    }
    expect(getGuestbookCopy("zh-CN").fieldEmail).toBe("邮箱（可选）");
    expect(getGuestbookCopy("zh-CN").fieldUrl).toBe("网站（可选）");
  });
});

describe("composer field alignment", () => {
  test("openGuestbookComposer keeps email/url labels concise and links email hint via aria-describedby", () => {
    class FakeNode {}
    interface FakeEl extends FakeNode {
      tag: string;
      className: string;
      textContent: string;
      id: string;
      htmlFor: string;
      type: string;
      autocomplete: string;
      maxLength: number;
      required: boolean;
      rows: number;
      placeholder: string;
      noValidate: boolean;
      disabled: boolean;
      dataset: Record<string, string>;
      style: Record<string, string>;
      attrs: Record<string, string>;
      children: FakeEl[];
      setAttribute: (k: string, v: string) => void;
      getAttribute: (k: string) => string | undefined;
      appendChild: (c: FakeEl) => FakeEl;
      append: (...nodes: FakeEl[]) => void;
      addEventListener: () => void;
      remove: () => void;
      focus: () => void;
    }

    const makeNode = (tag: string): FakeEl => {
      const node = Object.assign(new FakeNode(), {
        tag: tag.toLowerCase(),
        className: "",
        textContent: "",
        id: "",
        htmlFor: "",
        type: "",
        autocomplete: "",
        maxLength: 0,
        required: false,
        rows: 0,
        placeholder: "",
        noValidate: false,
        disabled: false,
        dataset: {},
        style: {},
        attrs: {},
        children: [] as FakeEl[],
        setAttribute(k: string, v: string) {
          node.attrs[k] = v;
        },
        getAttribute(k: string) {
          return node.attrs[k];
        },
        appendChild(c: FakeEl) {
          node.children.push(c);
          return c;
        },
        append(...nodes: FakeEl[]) {
          for (const n of nodes) node.children.push(n);
        },
        addEventListener: () => {},
        remove: () => {},
        focus: () => {},
      }) as FakeEl;
      return node;
    };

    const g = globalThis as unknown as { window?: unknown; document?: unknown; Node?: unknown };
    const prevWindow = g.window;
    const prevDocument = g.document;
    const prevNode = g.Node;
    const body = makeNode("body");
    g.Node = FakeNode;
    g.document = {
      body,
      createElement: (tag: string) => makeNode(tag),
      createElementNS: (_ns: string, tag: string) => makeNode(tag),
      createTextNode: (text: string) => {
        const t = makeNode("#text");
        t.textContent = text;
        return t;
      },
    };
    g.window = {
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    try {
      const copy = getGuestbookCopy("zh-CN");
      openGuestbookComposer({
        copy,
        turnstileSiteKey: "",
        onApproved: () => {},
      });

      const dialogContent = body.children.find((n) => n.className === "rin-dialog-content");
      expect(dialogContent).toBeDefined();
      const dialogBody = dialogContent?.children.find((n) => n.className === "rin-dialog-body");
      const form = dialogBody?.children[0];
      expect(form?.className).toBe("rin-gb-form");

      const row = form?.children.find((n) => n.className === "rin-gb-field-row");
      expect(row?.children).toHaveLength(2);
      const [emailGroup, urlGroup] = row!.children;

      expect(emailGroup!.children.map((c) => c.tag)).toEqual(["label", "input", "span"]);
      expect(emailGroup!.children[0]!.textContent).toBe("邮箱（可选）");
      expect(emailGroup!.children[1]!.getAttribute("aria-describedby")).toBe(
        "gb-author-email-hint",
      );
      expect(emailGroup!.children[2]!.className).toBe("rin-gb-field-hint");
      expect(emailGroup!.children[2]!.id).toBe("gb-author-email-hint");
      expect(emailGroup!.children[2]!.textContent).toBe("仅用于生成 Gravatar 头像");

      expect(urlGroup!.children.map((c) => c.tag)).toEqual(["label", "input"]);
      expect(urlGroup!.children[0]!.textContent).toBe("网站（可选）");
    } finally {
      g.window = prevWindow;
      g.document = prevDocument;
      g.Node = prevNode;
    }
  });
});

describe("url, hash, paths, and bounded cooldown", () => {
  test("sanitizes http/https URLs strictly and hashes Gravatar emails with SHA-256", async () => {
    expect(sanitizeHttpUrl("https://alice.example/blog")).toBe("https://alice.example/blog");
    expect(sanitizeHttpUrl("http://alice.example")).toBe("http://alice.example/");
    expect(sanitizeHttpUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeHttpUrl("data:text/html,hi")).toBe("");
    expect(isValidOptionalHttpUrl("")).toBe(true);
    expect(isValidOptionalHttpUrl("ftp://example.com")).toBe(false);

    const gravatar = await buildGravatarUrl("  Alice@Example.com ");
    const expected = await sha256Hex("alice@example.com");
    expect(gravatar).toBe(`https://www.gravatar.com/avatar/${expected}?d=identicon&s=80`);
    expect(gravatar).not.toContain("alice@example.com");
    expect(await buildGravatarUrl("")).toBe("");
  });

  test("matches guestbook paths and builds localized mirror paths", () => {
    expect(matchGuestbookPath("/guestbook")).toEqual({ page: "1" });
    expect(matchGuestbookPath("/guestbook/page/3")).toEqual({ page: "3" });
    expect(matchGuestbookPath("/guestbook/page/0")).toBeNull();
    expect(buildMirrorPathsForLocales(2, ["zh-CN", "en"], "zh-CN")).toEqual([
      "/guestbook",
      "/guestbook/page/2",
      "/en/guestbook",
      "/en/guestbook/page/2",
    ]);
  });

  test("bounded cooldown limiter enforces cooldown, expires TTL, and evicts oldest entries", () => {
    const limiter = new BoundedCooldownLimiter(2);
    expect(limiter.check("ip1", 30, 1000).allowed).toBe(true);
    limiter.record("ip1", 30, 1000);
    const blocked = limiter.check("ip1", 30, 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(21);
    expect(limiter.check("ip1", 30, 31_001).allowed).toBe(true);

    limiter.record("a", 60, 1000);
    limiter.record("b", 60, 1000);
    limiter.record("c", 60, 1000);
    expect(limiter.size).toBe(2);
    expect(limiter.check("a", 60, 2000).allowed).toBe(true);
    expect(limiter.check("b", 60, 2000).allowed).toBe(false);
    expect(limiter.check("c", 60, 2000).allowed).toBe(false);
    expect(limiter.check("b", 0, 2000).allowed).toBe(true);
  });
});

describe("D1 repository, HTTP routes, and MCP tools", () => {
  test("repository CRUD never exposes raw email and supports pin/reply/settings", async () => {
    const { db } = createSqliteD1();
    await ensureGuestbookTables(db);
    expect(GUESTBOOK_MIGRATIONS[0]!.name).toBe("0001_init_guestbook");

    const defSettings = await getGuestbookSettings(db);
    expect(defSettings).toEqual({
      preModeration: false,
      danmakuEnabled: true,
      cooldownSeconds: 30,
    });
    const nextSettings = await updateGuestbookSettings(db, {
      preModeration: true,
      danmakuEnabled: false,
      cooldownSeconds: 60,
    });
    expect(nextSettings.preModeration).toBe(true);

    const m1 = await createMessage(db, {
      authorName: "Alice",
      authorEmail: "secret@alice.example",
      authorUrl: "https://alice.example",
      mood: "coffee",
      content: "Hello wall!",
      status: "approved",
      ipHash: "hash-a",
    });
    const m2 = await createMessage(db, {
      authorName: "Bob",
      authorEmail: "secret@bob.example",
      authorUrl: "",
      mood: "idea",
      content: "Pending note",
      status: "pending",
      ipHash: "hash-b",
    });

    const pub = await listPublicMessages(db, { page: 1, pageSize: 10 });
    expect(pub.total).toBe(1);
    expect(pub.items[0]!.authorName).toBe("Alice");
    expect(JSON.stringify(pub)).not.toContain("secret@alice.example");
    expect(JSON.stringify(pub)).not.toContain("hash-a");

    const adminPending = await listAdminMessages(db, { status: "pending" });
    expect(adminPending.counts).toEqual({ all: 2, approved: 1, pending: 1 });
    expect(adminPending.items[0]!.hasEmail).toBe(true);
    expect(JSON.stringify(adminPending)).not.toContain("secret@bob.example");

    await moderateMessage(db, m2.item.id, "approve");
    await moderateMessage(db, m2.item.id, "pin");
    await moderateMessage(db, m1.item.id, "reply", "Welcome Alice!");

    const afterMod = await listPublicMessages(db, { page: 1, pageSize: 10 });
    expect(afterMod.total).toBe(2);
    expect(afterMod.items[0]!.authorName).toBe("Bob");
    expect(afterMod.items[0]!.isPinned).toBe(true);
    expect(afterMod.items[1]!.ownerReply).toBe("Welcome Alice!");

    expect(await deleteMessage(db, m2.item.id)).toBe(true);
    expect(await deleteMessage(db, 99999)).toBe(false);
  });

  test("public routes enforce validation, cooldown, Turnstile, and cache scopes", async () => {
    const { db } = createSqliteD1();
    await ensureGuestbookTables(db);
    let turnstileCalls = 0;
    const limiter = new BoundedCooldownLimiter();
    const pubApp = createFakePublicApp(db, {
      cooldownLimiter: limiter,
      getTurnstile: () => ({
        async verify(_db, token, _ip, bypass) {
          if (bypass) return;
          turnstileCalls += 1;
          if (token !== "valid-token") {
            throw new Error("bad token");
          }
        },
      }),
    });

    const badUrl = await pubApp.request("/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authorName: "Eve",
        authorUrl: "javascript:alert(1)",
        content: "hi",
        turnstileToken: "valid-token",
      }),
    });
    expect(badUrl.res.status).toBe(400);

    const okApproved = await pubApp.request("/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.2.3.4" },
      body: JSON.stringify({
        authorName: "Carol",
        authorEmail: "carol@example.com",
        mood: GUESTBOOK_MOOD_IDS[2],
        content: "First note",
        turnstileToken: "valid-token",
      }),
    });
    expect(okApproved.res.status).toBe(201);
    expect(turnstileCalls).toBe(1);
    expect(JSON.stringify(await okApproved.res.json())).not.toContain("carol@example.com");

    const cooled = await pubApp.request("/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.2.3.4" },
      body: JSON.stringify({
        authorName: "Carol",
        content: "Too fast",
        turnstileToken: "valid-token",
      }),
    });
    expect(cooled.res.status).toBe(429);
    expect(turnstileCalls).toBe(1);
    expect(cooled.res.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
    expect(Number(cooled.res.headers.get("Retry-After"))).toBeGreaterThan(0);

    await updateGuestbookSettings(db, { preModeration: true, cooldownSeconds: 0 });
    const pendingRes = await pubApp.request("/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "5.6.7.8" },
      body: JSON.stringify({
        authorName: "Dave",
        content: "Needs review",
        turnstileToken: "valid-token",
      }),
    });
    expect(pendingRes.res.status).toBe(201);
    const pendingJson = (await pendingRes.res.json()) as { status: string };
    expect(pendingJson.status).toBe("pending");
    expect(pendingRes.res.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
  });

  test("fails closed to preModeration when guestbook settings JSON is corrupt", async () => {
    const { db, raw } = createSqliteD1();
    await ensureGuestbookTables(db);
    raw
      .prepare(
        "INSERT INTO guestbook_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
      )
      .run("config", "{not-valid-json", new Date().toISOString());
    const origWarn = console.warn;
    console.warn = () => {};
    try {
      const settings = await getGuestbookSettings(db);
      expect(settings.preModeration).toBe(true);
    } finally {
      console.warn = origWarn;
    }
  });

  test("admin routes and MCP tools moderate, reply, update settings, and emit cache scope", async () => {
    const { db } = createSqliteD1();
    await ensureGuestbookTables(db);
    const created = await createMessage(db, {
      authorName: "Mina",
      authorEmail: "mina@example.com",
      authorUrl: "https://mina.example",
      mood: "balloon",
      content: "Nice blog!",
      status: "pending",
      ipHash: "hash-m",
    });

    const adminApp = createFakeAdminApp(db);
    const listRes = await adminApp.request("/messages?status=pending");
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as { total: number };
    expect(listData.total).toBe(1);

    const patchRes = await adminApp.request(`/messages/${created.item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve" }),
    });
    expect(patchRes.status).toBe(200);

    const settingsRes = await adminApp.request("/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preModeration: true, danmakuEnabled: false, cooldownSeconds: 45 }),
    });
    expect(settingsRes.status).toBe(200);

    const listTool = GUESTBOOK_MCP_TOOLS.find((t) => t.name === "list_guestbook_messages")!;
    const modTool = GUESTBOOK_MCP_TOOLS.find((t) => t.name === "moderate_guestbook_message")!;
    const replyTool = GUESTBOOK_MCP_TOOLS.find((t) => t.name === "reply_guestbook_message")!;
    const mcpCtx = { rawDb: db, db } as never;

    const listed = await listTool.execute({ status: "approved" }, mcpCtx);
    expect((listed.data as { total: number }).total).toBe(1);

    const pinned = await modTool.execute({ id: created.item.id, action: "pin" }, mcpCtx);
    expect(pinned.mutated).toBe(true);
    expect(pinned.cacheScope).toBe(GUESTBOOK_CACHE_SCOPE);

    const replied = await replyTool.execute({ id: created.item.id, reply: "Thank you!" }, mcpCtx);
    expect(replied.mutated).toBe(true);
    expect(replied.cacheScope).toBe(GUESTBOOK_CACHE_SCOPE);

    const delRes = await adminApp.request(`/messages/${created.item.id}`, { method: "DELETE" });
    expect(delRes.status).toBe(200);
  });

  test("SSR view escapes HTML, omits raw emails, and mirrorPaths caps at 20 pages", async () => {
    const { db } = createSqliteD1();
    await ensureGuestbookTables(db);
    const html = renderNode(
      renderGuestbookContent(
        {
          items: [
            {
              id: 1,
              authorName: "<script>alert(1)</script>",
              authorUrl: "https://example.com",
              avatarUrl: "https://www.gravatar.com/avatar/abc?d=identicon&s=80",
              mood: "sparkle",
              content: "<b>safe text</b>",
              isPinned: true,
              ownerReply: "<i>reply</i>",
              repliedAt: "2026-12-19T12:00:00.000Z",
              createdAt: "2026-12-19T10:00:00.000Z",
            },
          ],
          total: 40,
          page: 1,
          pageSize: 18,
          danmakuEnabled: true,
        },
        "en",
      ),
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;b&gt;safe text&lt;/b&gt;");
    expect(html).toContain("✨");
    expect(html).toContain("Pinned");
    expect(html).toContain("rin-gb-pagination-bar");
    expect(html).toContain("/guestbook/page/2");
    expect(html).toContain('class="rin-gb-danmaku-stage"');
    expect(html).toContain('data-gb-danmaku="true"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("rin-gb-danmaku-track");
    expect(html).not.toContain("rin-gb-danmaku-pill");

    const disabledHtml = renderNode(
      renderGuestbookContent(
        { items: [], total: 0, page: 1, pageSize: 18, danmakuEnabled: false },
        "en",
      ),
    );
    expect(disabledHtml).toContain("rin-gb-danmaku-stage");
    expect(disabledHtml).toMatch(/class="rin-gb-danmaku-stage"[^>]*hidden/);

    // Verify plugin exports register cleanly
    expect(guestbookServerPlugin.id).toBe("guestbook");
    expect(guestbookSsrPlugin.id).toBe("guestbook");
    expect(guestbookAdminPlugin.id).toBe("guestbook");

    const paths = await buildGuestbookMirrorPaths({
      db,
      locales: ["zh-CN", "en"],
      defaultLocale: "zh-CN",
    });
    expect(paths).toEqual(["/guestbook", "/en/guestbook"]);

    let capturedPage: MirrorableSsrPageDefinition<unknown> | undefined;
    guestbookSsrPlugin.apply(
      {
        require: () => ({
          addNavItem: () => () => {},
          addPage: (def: MirrorableSsrPageDefinition<unknown>) => {
            capturedPage = def;
            return () => {};
          },
        }),
        onDispose: () => {},
      } as never,
      {} as never,
    );
    expect(capturedPage?.pluginId).toBe("guestbook");
    expect(typeof capturedPage?.mirrorPaths).toBe("function");
    expect(buildMirrorPathsForLocales(MAX_MIRROR_PAGES, ["en"], "en").length).toBe(
      MAX_MIRROR_PAGES,
    );
  });

  test("danmaku lane engine enforces <= 12 node cap, lifecycle, and reduced motion", () => {
    interface FakeEl {
      tagName: string;
      className: string;
      textContent: string;
      hidden: boolean;
      offsetWidth: number;
      dataset: Record<string, string>;
      style: Record<string, string>;
      attributes: Record<string, string>;
      children: FakeEl[];
      parent: FakeEl | null;
      listeners: Map<string, Array<() => void>>;
      setAttribute(name: string, value: string): void;
      appendChild(child: FakeEl): FakeEl;
      replaceChildren(...next: FakeEl[]): void;
      remove(): void;
      addEventListener(type: string, cb: () => void): void;
      dispatch(type: string): void;
      matches(): boolean;
    }

    const makeEl = (tag: string): FakeEl => {
      const node: FakeEl = {
        tagName: tag.toUpperCase(),
        className: "",
        textContent: "",
        hidden: false,
        offsetWidth: 0,
        dataset: {},
        style: {},
        attributes: {},
        children: [],
        parent: null,
        listeners: new Map(),
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        appendChild(child) {
          child.parent = this;
          this.children.push(child);
          return child;
        },
        replaceChildren(...next) {
          for (const prev of this.children) prev.parent = null;
          this.children = [];
          for (const child of next) this.appendChild(child);
        },
        remove() {
          if (!this.parent) return;
          this.parent.children = this.parent.children.filter((c) => c !== this);
          this.parent = null;
        },
        addEventListener(type, cb) {
          const list = this.listeners.get(type) ?? [];
          list.push(cb);
          this.listeners.set(type, list);
        },
        dispatch(type) {
          const list = this.listeners.get(type) ?? [];
          this.listeners.delete(type);
          for (const cb of list) cb();
        },
        matches: () => false,
      };
      return node;
    };

    const g = globalThis as unknown as {
      window?: unknown;
      document?: unknown;
    };
    const prevWindow = g.window;
    const prevDocument = g.document;
    let reducedMotion = false;
    const docListeners = new Map<string, number>();

    g.document = {
      hidden: false,
      createElement: (tag: string) => makeEl(tag),
      addEventListener: (type: string) => docListeners.set(type, (docListeners.get(type) ?? 0) + 1),
      removeEventListener: (type: string) =>
        docListeners.set(type, Math.max(0, (docListeners.get(type) ?? 0) - 1)),
    };
    g.window = {
      innerWidth: 1280,
      matchMedia: () => ({
        get matches() {
          return reducedMotion;
        },
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    };

    const makeItem = (id: number, content = "Hello danmaku!"): GuestbookPublicMessageDTO => ({
      id,
      authorName: `User${id}`,
      authorUrl: "",
      avatarUrl: "",
      mood: "sparkle",
      content,
      isPinned: false,
      ownerReply: "",
      repliedAt: null,
      createdAt: "2026-12-20T00:00:00.000Z",
    });

    try {
      const stage = makeEl("div");
      const engine = createDanmakuEngine(stage as unknown as HTMLElement);
      expect(stage.hidden).toBe(false);

      // First 4 immediate launches spread across all 4 desktop lanes
      for (let i = 1; i <= 4; i += 1) engine.launchImmediate(makeItem(i));
      expect(stage.children.length).toBe(4);
      const tops = new Set(stage.children.map((c) => c.style.top));
      expect(tops).toEqual(new Set(["6%", "30%", "54%", "78%"]));

      // Long content is truncated to <= 48 chars
      engine.launchImmediate(makeItem(5, "A".repeat(80)));
      const textNode = stage.children[stage.children.length - 1]!.children[2]!;
      expect(textNode.textContent.length).toBeLessThanOrEqual(48);

      // Hard cap at <= 12 active DOM nodes
      for (let i = 6; i <= 20; i += 1) engine.launchImmediate(makeItem(i));
      expect(stage.children.length).toBe(12);

      // animationend removes bullet cleanly
      const victim = stage.children[0]!;
      victim.dispatch("animationend");
      expect(stage.children.length).toBe(11);

      // Disable clears and hides stage
      engine.setEnabled(false);
      expect(stage.hidden).toBe(true);
      expect(stage.children.length).toBe(0);

      // Reduced motion keeps stage hidden and blocks launches
      reducedMotion = true;
      engine.setEnabled(true);
      expect(stage.hidden).toBe(true);
      engine.launchImmediate(makeItem(99));
      expect(stage.children.length).toBe(0);

      engine.destroy();
      expect(docListeners.get("visibilitychange")).toBe(0);

      // Mobile viewport (< 640px) uses 3 lanes
      reducedMotion = false;
      (g.window as { innerWidth: number }).innerWidth = 390;
      const mobileStage = makeEl("div");
      const mobileEngine = createDanmakuEngine(mobileStage as unknown as HTMLElement);
      for (let i = 1; i <= 3; i += 1) mobileEngine.launchImmediate(makeItem(i));
      expect(new Set(mobileStage.children.map((c) => c.style.top))).toEqual(
        new Set(["10%", "42%", "74%"]),
      );
      mobileEngine.destroy();
    } finally {
      g.window = prevWindow;
      g.document = prevDocument;
    }
  });
});

describe("guestbook security regressions", () => {
  test("rejects credentialed URLs and wires rateLimit on POST /messages", async () => {
    const { sanitizeHttpUrl } = await import("../lib/url-and-hash.ts");
    expect(sanitizeHttpUrl("https://user:pass@example.com")).toBe("");
    expect(sanitizeHttpUrl("https://example.com/ok")).toBe("https://example.com/ok");

    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const routesSrc = readFileSync(resolve(import.meta.dir, "../server/routes-public.ts"), "utf8");
    expect(routesSrc).toContain(
      'rateLimit({ scope: "guestbook:post", limit: 10, windowSec: 60, skipAdmin: true })',
    );
  });
});

function createSpyD1(
  inner: RinD1Database,
  opts?: { writeError?: Error },
): { db: RinD1Database; ddlSqls: string[]; writeSqls: string[] } {
  const ddlSqls: string[] = [];
  const writeSqls: string[] = [];
  const wrapStmt = (stmt: RinD1PreparedStatement, isDdl: boolean, isWrite: boolean) => {
    const wrapped = {
      _inner: stmt,
      bind(...args: unknown[]) {
        return wrapStmt(stmt.bind(...args), isDdl, isWrite);
      },
      async first<T = Record<string, unknown>>() {
        if (isDdl) ddlSqls.push("first");
        if (isWrite && opts?.writeError) throw opts.writeError;
        return stmt.first<T>();
      },
      async all<T = Record<string, unknown>>() {
        if (isDdl) ddlSqls.push("all");
        if (isWrite && opts?.writeError) throw opts.writeError;
        return stmt.all<T>();
      },
      async run() {
        if (isDdl) ddlSqls.push("run");
        if (isWrite && opts?.writeError) throw opts.writeError;
        return stmt.run();
      },
    };
    return wrapped as unknown as RinD1PreparedStatement;
  };
  const db = {
    prepare(sql: string) {
      const isDdl = /^\s*(CREATE|ALTER|DROP|PRAGMA)\b/i.test(sql);
      const isWrite = /^\s*(CREATE|ALTER|DROP|PRAGMA|INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
      if (isDdl) ddlSqls.push(sql);
      if (isWrite) writeSqls.push(sql);
      return wrapStmt(inner.prepare(sql), false, isWrite);
    },
    async batch(statements: RinD1PreparedStatement[]) {
      if (opts?.writeError) throw opts.writeError;
      const rawStmts = statements.map((s) => {
        const maybeWrapped = s as unknown as { _inner?: RinD1PreparedStatement };
        return maybeWrapped._inner ?? s;
      });
      return inner.batch(rawStmts);
    },
  } as unknown as RinD1Database;
  return { db, ddlSqls, writeSqls };
}

describe("D1 read-path lazy schema & write-quota resilience", () => {
  test("read paths execute zero DDL statements when tables already exist", async () => {
    const { db } = createSqliteD1();
    await ensureGuestbookTables(db);
    await createMessage(db, {
      authorName: "Alice",
      authorEmail: "",
      authorUrl: "",
      mood: "sparkle",
      content: "Existing message",
      status: "approved",
      ipHash: "h1",
    });

    const writeError = new Error("D1_ERROR: daily row write limit exceeded");
    const spy = createSpyD1(db, { writeError });

    const pubApp = createFakePublicApp(spy.db);
    const pubRes = await pubApp.request("/messages");
    expect(pubRes.res.status).toBe(200);
    expect(((await pubRes.res.json()) as { total: number }).total).toBe(1);

    const adminApp = createFakeAdminApp(spy.db);
    const adminListRes = await adminApp.request("/messages");
    expect(adminListRes.status).toBe(200);
    expect(((await adminListRes.json()) as { total: number }).total).toBe(1);

    const adminSettingsRes = await adminApp.request("/settings");
    expect(adminSettingsRes.status).toBe(200);

    const mirrorPaths = await buildGuestbookMirrorPaths({
      db: spy.db,
      locales: ["zh-CN", "en"],
      defaultLocale: "zh-CN",
    });
    expect(mirrorPaths).toEqual(["/guestbook", "/en/guestbook"]);

    let capturedPage: MirrorableSsrPageDefinition<unknown> | undefined;
    guestbookSsrPlugin.apply(
      {
        require: () => ({
          addNavItem: () => () => {},
          addPage: (def: MirrorableSsrPageDefinition<unknown>) => {
            capturedPage = def;
            return () => {};
          },
        }),
        onDispose: () => {},
      } as never,
      {} as never,
    );
    const loaded = await capturedPage!.load!(
      {
        db: spy.db,
        url: new URL("http://localhost/guestbook"),
        preloadedSite: { locale: "en" },
      } as never,
      {},
    );
    expect((loaded as { data: { total: number } }).data.total).toBe(1);

    const listTool = GUESTBOOK_MCP_TOOLS.find((t) => t.name === "list_guestbook_messages")!;
    const mcpRes = await listTool.execute({}, { rawDb: spy.db, db: spy.db } as never);
    expect((mcpRes.data as { total: number }).total).toBe(1);

    expect(spy.ddlSqls).toHaveLength(0);
  });

  test("cold read-only D1 returns empty/default DTOs with zero DDL/PRAGMA across GET/SSR/mirror paths", async () => {
    const writeError = new Error("D1_ERROR: daily row write limit exceeded");
    const cases: Array<() => Promise<unknown>> = [
      async () => {
        const { db } = createSqliteD1();
        const spy = createSpyD1(db, { writeError });
        const res = await createFakePublicApp(spy.db).request("/messages?page=3&pageSize=12");
        expect(res.res.status).toBe(200);
        expect(await res.res.json()).toEqual({
          items: [],
          total: 0,
          page: 1,
          pageSize: 12,
          danmakuEnabled: true,
        });
        expect(spy.ddlSqls).toHaveLength(0);
        expect(spy.writeSqls).toHaveLength(0);
      },
      async () => {
        const { db } = createSqliteD1();
        const spy = createSpyD1(db, { writeError });
        const res = await createFakeAdminApp(spy.db).request(
          "/messages?page=2&pageSize=15&status=pending",
        );
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
          items: [],
          total: 0,
          page: 1,
          pageSize: 15,
          counts: { all: 0, approved: 0, pending: 0 },
        });
        expect(spy.ddlSqls).toHaveLength(0);
        expect(spy.writeSqls).toHaveLength(0);
      },
      async () => {
        const { db } = createSqliteD1();
        const spy = createSpyD1(db, { writeError });
        const res = await createFakeAdminApp(spy.db).request("/settings");
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
          settings: { preModeration: false, danmakuEnabled: true, cooldownSeconds: 30 },
        });
        expect(spy.ddlSqls).toHaveLength(0);
        expect(spy.writeSqls).toHaveLength(0);
      },
      async () => {
        const { db } = createSqliteD1();
        const spy = createSpyD1(db, { writeError });
        const paths = await buildGuestbookMirrorPaths({
          db: spy.db,
          locales: ["zh-CN", "en"],
          defaultLocale: "zh-CN",
        });
        expect(paths).toEqual(["/guestbook", "/en/guestbook"]);
        expect(spy.ddlSqls).toHaveLength(0);
        expect(spy.writeSqls).toHaveLength(0);
      },
      async () => {
        const { db } = createSqliteD1();
        const spy = createSpyD1(db, { writeError });
        let capturedPage: MirrorableSsrPageDefinition<unknown> | undefined;
        guestbookSsrPlugin.apply(
          {
            require: () => ({
              addNavItem: () => () => {},
              addPage: (def: MirrorableSsrPageDefinition<unknown>) => {
                capturedPage = def;
                return () => {};
              },
            }),
            onDispose: () => {},
          } as never,
          {} as never,
        );
        const loaded = await capturedPage!.load!(
          {
            db: spy.db,
            url: new URL("http://localhost/guestbook?page=4"),
            preloadedSite: { locale: "en" },
          } as never,
          {},
        );
        expect((loaded as { data: unknown }).data).toEqual({
          items: [],
          total: 0,
          page: 1,
          pageSize: 18,
          danmakuEnabled: true,
        });
        expect(spy.ddlSqls).toHaveLength(0);
        expect(spy.writeSqls).toHaveLength(0);
      },
      async () => {
        const { db } = createSqliteD1();
        const spy = createSpyD1(db, { writeError });
        const listTool = GUESTBOOK_MCP_TOOLS.find((t) => t.name === "list_guestbook_messages")!;
        const mcpRes = await listTool.execute({ status: "pending", page: 2, pageSize: 15 }, {
          rawDb: spy.db,
          db: spy.db,
        } as never);
        expect(mcpRes.isError).toBeUndefined();
        expect(mcpRes.data).toEqual({
          items: [],
          total: 0,
          page: 1,
          pageSize: 15,
          counts: { all: 0, approved: 0, pending: 0 },
        });
        expect(spy.ddlSqls).toHaveLength(0);
        expect(spy.writeSqls).toHaveLength(0);
      },
    ];
    for (const run of cases) {
      await run();
    }

    // Non-schema errors must still propagate on read paths and in withGuestbookSchema
    const brokenDb = {
      prepare() {
        return {
          bind() {
            return this;
          },
          async first() {
            throw new Error("D1_ERROR: exceeded quota");
          },
          async all() {
            throw new Error("D1_ERROR: exceeded quota");
          },
          async run() {
            throw new Error("D1_ERROR: exceeded quota");
          },
        };
      },
    } as unknown as RinD1Database;
    const pubErr = await createFakePublicApp(brokenDb).request("/messages");
    expect(pubErr.res.status).toBe(500);
    const adminMsgErr = await createFakeAdminApp(brokenDb).request("/messages");
    expect(adminMsgErr.status).toBe(500);
    const adminSettingsErr = await createFakeAdminApp(brokenDb).request("/settings");
    expect(adminSettingsErr.status).toBe(500);
    await expect(
      buildGuestbookMirrorPaths({ db: brokenDb, locales: ["en"], defaultLocale: "en" }),
    ).rejects.toThrow("exceeded quota");
    const listTool = GUESTBOOK_MCP_TOOLS.find((t) => t.name === "list_guestbook_messages")!;
    await expect(listTool.execute({}, { rawDb: brokenDb, db: brokenDb } as never)).rejects.toThrow(
      "exceeded quota",
    );
    await expect(
      withGuestbookSchema(brokenDb, async () => {
        throw new Error("D1_ERROR: exceeded quota");
      }),
    ).rejects.toThrow("exceeded quota");
  });

  test("admin mutations degrade to 503 with X-Rin-Degraded and skip bookmark on D1 write quota", async () => {
    const routesSrc = readFileSync(join(ROOT, "src/server/routes-public.ts"), "utf8");
    expect(routesSrc).not.toContain("D1_QUOTA_ERROR_RE");
    expect(routesSrc).toContain(
      'import { AppError, isD1ReadOnlyOrQuotaError, validateJson } from "@openrin/server/errors";',
    );

    const { db } = createSqliteD1();
    await ensureGuestbookTables(db);
    const created = await createMessage(db, {
      authorName: "Alice",
      authorEmail: "",
      authorUrl: "",
      mood: "sparkle",
      content: "Test",
      status: "pending",
      ipHash: "h1",
    });

    const spy = createSpyD1(db, {
      writeError: new Error("D1_ERROR: daily row write limit exceeded"),
    });
    const adminApp = createFakeAdminApp(spy.db);
    const warnings: unknown[][] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args);
    };
    try {
      const patchRes = await adminApp.request(`/messages/${created.item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      });
      expect(patchRes.status).toBe(503);
      expect(patchRes.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
      expect(patchRes.headers.get("Cache-Control")).toBe("no-store");
      expect(patchRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

      const delRes = await adminApp.request(`/messages/${created.item.id}`, {
        method: "DELETE",
      });
      expect(delRes.status).toBe(503);
      expect(delRes.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
      expect(delRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

      const putRes = await adminApp.request("/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preModeration: true }),
      });
      expect(putRes.status).toBe(503);
      expect(putRes.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
      expect(putRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

      expect(warnings.length).toBe(3);
    } finally {
      console.warn = origWarn;
    }

    // Non-quota error still propagates as 500
    const unexpectedSpy = createSpyD1(db, { writeError: new Error("SQLITE_CORRUPT: disk error") });
    const errRes = await createFakeAdminApp(unexpectedSpy.db).request(
      `/messages/${created.item.id}`,
      { method: "DELETE" },
    );
    expect(errRes.status).toBe(500);
    expect(errRes.headers.get("X-Rin-Degraded")).toBeNull();
  });

  test("updateGuestbookSettings skips redundant D1 write when normalized settings are unchanged", async () => {
    const { db, raw } = createSqliteD1();
    await ensureGuestbookTables(db);

    // Unchanged defaults on fresh DB skip write
    const spy0 = createSpyD1(db);
    const defResult = await updateGuestbookSettings(spy0.db, {
      preModeration: false,
      danmakuEnabled: true,
      cooldownSeconds: 30,
    });
    expect(defResult).toEqual({ preModeration: false, danmakuEnabled: true, cooldownSeconds: 30 });
    expect(spy0.writeSqls).toHaveLength(0);

    // Actual change performs write
    const spy1 = createSpyD1(db);
    const changed = await updateGuestbookSettings(spy1.db, {
      preModeration: true,
      cooldownSeconds: 60,
    });
    expect(changed).toEqual({ preModeration: true, danmakuEnabled: true, cooldownSeconds: 60 });
    expect(spy1.writeSqls).toHaveLength(1);

    // Repeating same normalized settings skips write
    const spy2 = createSpyD1(db);
    const unchanged = await updateGuestbookSettings(spy2.db, { preModeration: true });
    expect(unchanged).toEqual({ preModeration: true, danmakuEnabled: true, cooldownSeconds: 60 });
    expect(spy2.writeSqls).toHaveLength(0);

    // Corrupt row must still be overwritten/repaired even if target matches fail-closed defaults
    raw
      .prepare(
        "INSERT INTO guestbook_settings (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
      )
      .run("config", "{corrupt-json", new Date().toISOString());
    const spy3 = createSpyD1(db);
    const origWarn = console.warn;
    console.warn = () => {};
    try {
      const repaired = await updateGuestbookSettings(spy3.db, { preModeration: true });
      expect(repaired).toEqual({ preModeration: true, danmakuEnabled: true, cooldownSeconds: 30 });
      expect(spy3.writeSqls).toHaveLength(1);
    } finally {
      console.warn = origWarn;
    }
  });

  test("POST /messages degrades to 503 with X-Rin-Degraded on D1 write-quota or read-only errors", async () => {
    for (const message of [
      "D1_ERROR: daily row write limit exceeded",
      "attempt to write a readonly database",
      "SQLITE_READONLY: database is read-only",
    ]) {
      const { db } = createSqliteD1();
      await ensureGuestbookTables(db);
      const spy = createSpyD1(db, { writeError: new Error(message) });
      const limiter = new BoundedCooldownLimiter();
      const pubApp = createFakePublicApp(spy.db, { cooldownLimiter: limiter });

      const warnings: unknown[][] = [];
      const origWarn = console.warn;
      console.warn = (...args: unknown[]) => {
        warnings.push(args);
      };
      try {
        const postRes = await pubApp.request("/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "CF-Connecting-IP": "9.9.9.9",
          },
          body: JSON.stringify({
            authorName: "Grace",
            content: "Hello during quota limit",
          }),
        });
        expect(postRes.res.status).toBe(503);
        expect(postRes.res.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
        expect(postRes.res.headers.get("Cache-Control")).toBe("no-store");
        expect(postRes.res.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
        const body = (await postRes.res.json()) as {
          error: string;
          code: string;
          degraded: boolean;
        };
        expect(body.error).toBe("SERVICE_UNAVAILABLE");
        expect(body.code).toBe("guestbook.writeUnavailable");
        expect(body.degraded).toBe(true);
        expect(warnings.length).toBe(1);
        expect(spy.ddlSqls).toHaveLength(0);
        expect(limiter.size).toBe(0);
      } finally {
        console.warn = origWarn;
      }
    }

    // Unexpected non-quota error must still propagate as 500
    const { db } = createSqliteD1();
    await ensureGuestbookTables(db);
    const unexpectedSpy = createSpyD1(db, { writeError: new Error("SQLITE_CORRUPT: disk error") });
    const pubApp = createFakePublicApp(unexpectedSpy.db);
    const errRes = await pubApp.request("/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authorName: "Grace",
        content: "Unexpected DB error",
      }),
    });
    expect(errRes.res.status).toBe(500);
    expect(errRes.res.headers.get("X-Rin-Degraded")).toBeNull();
  });
});

describe("server plugin Turnstile AOT & lifecycle", () => {
  test("server plugin declares optional turnstile injection and tracks dynamic turnstile lifecycle", async () => {
    const injectSpec = normalizeInject(guestbookServerPlugin.inject);
    expect(injectSpec.required).toEqual(["db", "router"]);
    expect(injectSpec.optional).toContain("turnstile");

    const { db } = createSqliteD1();
    await ensureGuestbookTables(db);

    const kernel = createKernel();
    const root = new Router<ServerEnv>();
    root.onError((err, c) => {
      if (err instanceof AppError) {
        return c.json({ error: err.code, code: err.messageKey }, err.status as 400);
      }
      return c.json({ error: String(err) }, 500);
    });
    root.use("*", async (c, next) => {
      c.set("rawDb", db as never);
      c.set("db", db as never);
      c.set("user", null as never);
      await next();
    });

    kernel.provide("db", {
      raw: db,
      kv: () => ({}) as never,
      tableName: (_pluginId, name) => name,
    });
    kernel.provide("router", {
      route(prefix, sub) {
        root.route(prefix, sub as unknown as Router<ServerEnv>);
        return () => {};
      },
      lazy: () => () => {},
      use: () => () => {},
    });

    const postNote = (ip: string, token?: string) =>
      root.fetch(
        new Request("http://localhost/v1/guestbook/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "CF-Connecting-IP": ip,
          },
          body: JSON.stringify({
            authorName: "Tester",
            content: "Dynamic turnstile lifecycle check",
            ...(token ? { turnstileToken: token } : {}),
          }),
        }),
      );

    let v1Calls = 0;
    const disposeV1 = kernel.provide("turnstile", {
      async verify(_db, token) {
        v1Calls += 1;
        if (token !== "v1-token") {
          throw new AppError("FORBIDDEN", 403, "turnstile.failed");
        }
      },
      async verifyWithConfig() {},
    });

    await kernel.mount("guestbook", guestbookServerPlugin);
    await kernel.flush();

    // Initially-active turnstile is enforced
    const blockedByV1 = await postNote("10.0.0.1", "wrong-token");
    expect(blockedByV1.status).toBe(403);
    expect(v1Calls).toBe(1);

    // Disposing turnstile clears stale reference cleanly
    disposeV1();
    await kernel.flush();
    const afterDispose = await postNote("10.0.0.2");
    expect(afterDispose.status).toBe(201);
    expect(v1Calls).toBe(1);

    // Re-registering turnstile dynamically re-wires verification
    let v2Calls = 0;
    const disposeV2 = kernel.provide("turnstile", {
      async verify(_db, token) {
        v2Calls += 1;
        if (token !== "v2-token") {
          throw new AppError("FORBIDDEN", 403, "turnstile.failed");
        }
      },
      async verifyWithConfig() {},
    });
    await kernel.flush();

    const blockedByV2 = await postNote("10.0.0.3", "v1-token");
    expect(blockedByV2.status).toBe(403);
    expect(v2Calls).toBe(1);

    const passedByV2 = await postNote("10.0.0.4", "v2-token");
    expect(passedByV2.status).toBe(201);
    expect(v2Calls).toBe(2);

    disposeV2();
    await kernel.disposeAll();
  });
});
