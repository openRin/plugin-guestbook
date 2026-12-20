# Guestbook & Danmaku Wall

`@openrin/plugin-guestbook` (repository `openRin/plugin-guestbook`) is an official standalone OpenRin plugin that adds a postcard-style guestbook wall (`/guestbook`) with mood stickers, an optional toggleable Danmaku strip, pre-moderation, cooldown rate limiting, pinned notes, and owner replies.

## Highlights

- **Postcard grid & above-the-fold layout**: Pure-white rounded note cards with subtle 1px borders display a mood sticker (`✨`, `☕`, `🌿`, `🎈`, `💡`), avatar (initial or Gravatar SHA-256 hash — raw email is never exposed), optional website link, pinned badge, and inline owner reply. The top bar stays compact with a "Write a Note" modal trigger.
- **Top-1/4 Viewport Danmaku Overlay**: A toggleable multi-lane floating danmaku overlay across the top 25% of the viewport (collision-free lane scheduling, hover-to-pause, instant launch for newly submitted notes) that respects `prefers-reduced-motion` and uses zero Vue and zero `innerHTML`.
- **Privacy & safety**: Uses Web Crypto SHA-256 for Gravatar and IP hashes, validates `http://` / `https://` website URLs strictly, enforces a bounded per-IP cooldown `Map` (TTL + max-size eviction), and optionally verifies Turnstile tokens when the Turnstile service is available.
- **R2 Static Mirror friendly**: Declares `pluginId: "guestbook"` and `mirrorPaths` (up to 20 pages per locale). The client island hydrates approved notes live via API and handles modal submissions. Approved writes and admin/MCP mutations emit `X-Rin-Cache-Scope: plugin:guestbook`; pending public submissions use `none` and skip D1 bookmarks.
- **4-locale i18n & MCP tools**: Ships `en`, `zh-CN`, `zh-TW`, and `ja` dictionaries and registers `list_guestbook_messages`, `moderate_guestbook_message`, and `reply_guestbook_message`.

## Preview

![Guestbook /guestbook postcard wall with top danmaku ticker and owner replies](/screenshots/plugin-guestbook-public.webp)

![Guestbook admin moderation queue with pin and reply actions](/screenshots/plugin-guestbook-admin.webp)

## Install & Quick Setup

1. Add the plugin to `RIN_PLUGINS` in your OpenRin deployment environment:

```bash
RIN_PLUGINS="openRin/plugin-guestbook#main"
```

2. Redeploy and open **Guestbook** (`/admin/guestbook`) in the Admin console:
   - Filter notes by **All / Pending / Approved**;
   - Approve, reject, pin/unpin, reply to, or delete notes;
   - Click **Settings** in the top bar to configure pre-moderation, default Danmaku visibility, and submit cooldown seconds.
3. A **Guestbook** navigation item (`/guestbook`) automatically appears on your site.

<details>
<summary>Developer Reference (Manifest, Schema, API & MCP)</summary>

### Plugin Manifest

| Field | Value |
| --- | --- |
| `manifestVersion` | `2` |
| `id` | `guestbook` |
| `kind` | `plugin` |
| `author` | `openRin` |
| `defaultEnabled` | `true` |
| `islands` | `{ "guestbook": "./src/island.ts" }` |
| `serverCapabilities.routes` | `["/v1/admin/guestbook", "/v1/guestbook"]` |
| `serverCapabilities.publicReadRoutes` | `["/v1/guestbook"]` |
| `serverCapabilities.services` | `["db", "router", "mcp"]` |

### Database Schema (`0001_init_guestbook`)

- `guestbook_messages`: Stores `id`, `author_name`, `author_email` (never exposed publicly), `author_url`, `mood`, `content`, `status` (`approved` / `pending`), `is_pinned`, `owner_reply`, `replied_at`, `ip_hash`, and `created_at`.
- `guestbook_settings`: Stores `preModeration`, `danmakuEnabled`, and `cooldownSeconds`.

### Public HTTP API

Mounted at `/api/v1/guestbook`:

| Method & Path | Description |
| --- | --- |
| `GET /messages` | Returns paginated approved messages (without raw email or `ip_hash`), total count, and public settings (`danmakuEnabled`). |
| `POST /messages` | Submit a new note with strict `@openrin/contracts` validation, optional Turnstile verification, and bounded IP cooldown. Pending writes set `none` cache scope and skip D1 bookmarks; approved writes emit `plugin:guestbook`. |

### Admin HTTP API

Mounted at `/api/v1/admin/guestbook` and protected by `site:manage`:

| Method & Path | Description |
| --- | --- |
| `GET /messages` | Paginated list filtered by status (`all` / `pending` / `approved`) with status counts. |
| `PATCH /messages/:id` | Moderate a note (`approve` / `reject` / `pin` / `unpin` / `reply`); emits `plugin:guestbook`. |
| `DELETE /messages/:id` | Delete a note; emits `plugin:guestbook`. |
| `GET /settings` | Read guestbook settings. |
| `PUT /settings` | Update pre-moderation, default Danmaku flag, and cooldown seconds; emits `plugin:guestbook`. |

### MCP Tools

- `list_guestbook_messages` (read-only): List messages with optional status filter and pagination.
- `moderate_guestbook_message` (mutating): Apply `approve`, `reject`, `pin`, or `unpin` to a message.
- `reply_guestbook_message` (mutating): Write or update the owner reply for a message.

</details>
