# `@openrin/plugin-guestbook`

Official standalone OpenRin plugin (`openRin/plugin-guestbook`) that adds a postcard-style guestbook wall (`/guestbook`) with mood stickers, an optional toggleable Danmaku floating strip, moderation controls, owner replies, and MCP tools.

## Documentation

- [English Docs](./docs/en_US/index.md)
- [中文文档](./docs/zh_CN/index.md)

## Preview

<a href="https://docs.openrin.org/screenshots/plugin-guestbook-public.webp"><img src="https://docs.openrin.org/screenshots/plugin-guestbook-public-1440w.webp" alt="Guestbook /guestbook postcard wall with top danmaku ticker and owner replies" /></a>

<a href="https://docs.openrin.org/screenshots/plugin-guestbook-admin.webp"><img src="https://docs.openrin.org/screenshots/plugin-guestbook-admin-1440w.webp" alt="Guestbook admin moderation queue with pin and reply actions" /></a>

## Quick Install

Add the plugin to `RIN_PLUGINS` in your OpenRin deployment environment:

```bash
RIN_PLUGINS="openRin/plugin-guestbook#main"
```

## Development

```bash
bun install
bun run check
bun test
```

## License

[MIT](./LICENSE)
