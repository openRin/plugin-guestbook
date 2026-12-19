# AGENTS.md — `@openrin/plugin-guestbook`

Official standalone OpenRin plugin (`openRin/plugin-guestbook`) providing a postcard guestbook wall (`/guestbook`), mood stickers, optional Danmaku floating note strip, moderation, owner replies, and MCP tools.

## Commands

- `bun install` — install dependencies (`@openrin/*@1.0.1`).
- `bun run check` — run `tsc --noEmit`.
- `bun test` — run unit and integration tests (`bun:sqlite`).

## Conventions & Guardrails

- **Workers Free Tier**: No `waitUntil`, no Node-only APIs in `src/`. Use Web Crypto SHA-256 for IP and Gravatar hashes.
- **Privacy & Safety**: Never expose raw `author_email` or `ip_hash` in public SSR HTML, data attributes, API responses, or MCP tools. Strictly validate website URLs (`^https?://`).
- **Bounded Rate Limiting**: Keep the per-IP cooldown `Map` strictly bounded with TTL expiry and max-size eviction.
- **Zero `innerHTML` Island**: `src/island.ts` uses pure DOM APIs (`createElement`/`textContent`/`replaceChildren`) with zero Vue and zero HTML injection sinks.
- **Cache Scopes**: Emit `setCacheScope(c, "plugin:guestbook")` on approved writes and admin/MCP mutations; emit `setCacheScope(c, "none")` + `skipD1Bookmark(c)` on pending public submissions.
- **Styling**: Pure `.less` consuming global `var(--rin-*)` tokens. Never use `@import "@openrin/ui/styles/*.less"`, Tailwind, or `border-left*` / `border-inline-start*`.
- **i18n**: Keep all 4 locales (`en`, `zh-CN`, `zh-TW`, `ja`) in strict key parity inside `src/i18n/`.
- **Docs**: Keep `docs/zh_CN/index.md` (`# 留言板与弹幕墙`) and `docs/en_US/index.md` (`# Guestbook & Danmaku Wall`) concise and aligned with `rin.plugin.json`.
- **Files**: Target `< 300` lines per file, `strict: true`, zero `any`, zero hand-written `<svg>`.
