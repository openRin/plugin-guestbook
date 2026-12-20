# 留言板与弹幕墙

`@openrin/plugin-guestbook`（仓库 `openRin/plugin-guestbook`）是 OpenRin 官方独立插件，提供明信片式公开留言板（`/guestbook`），支持心情贴纸、可选弹幕飘字条、先审后发开关、冷却限流、置顶与站长回复。

## 核心亮点

- **明信片卡片墙与首屏优先**：纯白圆角卡片搭配 1px 细边框展示心情贴纸（`✨`、`☕`、`🌿`、`🎈`、`💡`）、头像（首字母或 Gravatar SHA-256 哈希，绝不暴露原始邮箱）、可选个人网站链接、置顶徽章与站长回复；顶部工具栏保持紧凑，点击「写留言」通过弹窗提交。
- **顶部 1/4 视口弹幕层**：页面顶部 1/4 区域提供可随时开关的多泳道真实弹幕飘字层（防重叠调度、悬停暂停、新留言即时发射），尊重系统 `prefers-reduced-motion` 设置，零 Vue、零 `innerHTML`。
- **隐私与安全防护**：使用 Web Crypto SHA-256 计算 Gravatar 哈希与 IP 哈希；严格校验 `http://` / `https://` 外链；内置有界 TTL/LRU 冷却限流 `Map`；若站点已启用 Turnstile 服务则自动衔接验证。
- **R2 静态镜像友好**：声明 `pluginId: "guestbook"` 与 `mirrorPaths`（单语种最多 20 页）；前台交互岛在空闲时机水合，实时拉取已通过留言并支持弹窗提交；已通过写入与管理/MCP 变更发出 `X-Rin-Cache-Scope: plugin:guestbook`，待审核公开提交自动调用 `none` 与跳过书签。
- **四语言与 MCP 集成**：内置 `en`、`zh-CN`、`zh-TW`、`ja` 完整词典，并注册 `list_guestbook_messages`、`moderate_guestbook_message`、`reply_guestbook_message` 三个 MCP 工具。

## 界面预览

![留言板 /guestbook 明信片墙与顶部轻盈弹幕轮播](/screenshots/plugin-guestbook-public.webp)

![留言板管理后台审核队列、置顶与快捷回复界面](/screenshots/plugin-guestbook-admin.webp)

## 安装与快速配置

1. 在站点部署环境变量 `RIN_PLUGINS` 中加入本插件：

```bash
RIN_PLUGINS="openRin/plugin-guestbook#main"
```

2. 重新部署后进入管理后台 **留言板**（`/admin/guestbook`）：
   - 通过状态筛选条切换「全部 / 待审核 / 已通过」留言；
   - 对留言执行通过、拒绝、置顶/取消置顶、回复或删除；
   - 点击右上角「设置」按钮配置先审后发、弹幕默认开关与提交冷却秒数。
3. 前台导航栏将自动出现 **留言板** 入口（`/guestbook`）。

<details>
<summary>开发者参考（清单、数据表、API 与 MCP）</summary>

### 插件清单

| 字段 | 值 |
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

### 数据库表与迁移（`0001_init_guestbook`）

- `guestbook_messages`：字段包括 `id`、`author_name`、`author_email`（仅后台与哈希使用，永不对外返回）、`author_url`、`mood`、`content`、`status`（`approved` / `pending`）、`is_pinned`、`owner_reply`、`replied_at`、`ip_hash`、`created_at`。
- `guestbook_settings`：按键值保存 `preModeration`、`danmakuEnabled`、`cooldownSeconds` 配置。

### 公开 HTTP API

挂载于 `/api/v1/guestbook`：

| 方法与路径 | 说明 |
| --- | --- |
| `GET /messages` | 分页返回已通过的留言列表（不含原始邮箱与 `ip_hash`）、总数及当前弹幕默认配置。 |
| `POST /messages` | 提交新留言；校验 `@openrin/contracts` 模式、可选 Turnstile 令牌及有界 IP 冷却限流。待审核写入标记 `X-Rin-Cache-Scope: none` 与跳过 D1 书签；直接通过写入标记 `plugin:guestbook`。 |

### 管理端 HTTP API

挂载于 `/api/v1/admin/guestbook`，要求 `site:manage` 权限：

| 方法与路径 | 说明 |
| --- | --- |
| `GET /messages` | 按状态（`all` / `pending` / `approved`）分页查询留言与状态统计。 |
| `PATCH /messages/:id` | 执行操作 `approve` / `reject` / `pin` / `unpin` / `reply`（更新后标记 `plugin:guestbook`）。 |
| `DELETE /messages/:id` | 删除指定留言（标记 `plugin:guestbook`）。 |
| `GET /settings` | 读取留言板设置。 |
| `PUT /settings` | 更新先审后发、弹幕默认开关与冷却秒数（标记 `plugin:guestbook`）。 |

### MCP 工具

- `list_guestbook_messages`（只读）：按状态与分页查看留言。
- `moderate_guestbook_message`（写入）：对指定留言执行 `approve` / `reject` / `pin` / `unpin`。
- `reply_guestbook_message`（写入）：为指定留言写入或更新站长回复。

</details>
