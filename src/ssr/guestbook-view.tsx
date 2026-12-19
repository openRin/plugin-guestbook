/** @jsxImportSource @openrin/jsx */
import type { SsrNode } from "@openrin/jsx";
import { Avatar, Column, Container, Icon, Row, Surface, Text } from "@openrin/ui/ssr";
import { ExternalLink, MessageSquarePlus, Pin, Sparkles } from "lucide";
import { getGuestbookCopy } from "../i18n/public.ts";
import { buildGuestbookHref, getLocalePrefix } from "../lib/paths.ts";
import {
  getMoodEmoji,
  type GuestbookPublicMessageDTO,
} from "../lib/types.ts";
import { getAuthorInitial, sanitizeHttpUrl } from "../lib/url-and-hash.ts";

export interface GuestbookPageData {
  items: GuestbookPublicMessageDTO[];
  total: number;
  page: number;
  pageSize: number;
  danmakuEnabled: boolean;
  turnstileSiteKey?: string;
}

function formatDate(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso.slice(0, 10);
  return new Date(ms).toISOString().slice(0, 10);
}

function formatTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ""));
}

export function renderGuestbookContent(
  data: GuestbookPageData,
  locale: string,
  islandNode?: SsrNode,
  defaultLocale?: string,
): SsrNode {
  const copy = getGuestbookCopy(locale);
  const totalPages = Math.max(1, Math.ceil(data.total / Math.max(1, data.pageSize)));
  const localePrefix = getLocalePrefix(locale, defaultLocale);

  return (
    <Container size="lg">
      <div
        data-gb-root="true"
        data-gb-page={String(data.page)}
        data-gb-page-size={String(data.pageSize)}
        data-gb-total={String(data.total)}
        data-gb-danmaku-enabled={data.danmakuEnabled ? "true" : "false"}
        data-gb-locale={locale}
        data-gb-locale-prefix={localePrefix}
        data-gb-turnstile-key={data.turnstileSiteKey ?? ""}
        data-gb-count-tpl={copy.countLabel}
        data-gb-prev-label={copy.prevPage}
        data-gb-next-label={copy.nextPage}
        data-gb-page-info={copy.pageInfo}
        data-gb-empty-title={copy.emptyTitle}
        data-gb-empty-desc={copy.emptyDesc}
        data-gb-pinned-label={copy.pinnedBadge}
        data-gb-reply-label={copy.ownerReplyLabel}
        data-gb-danmaku-on={copy.danmakuOn}
        data-gb-danmaku-off={copy.danmakuOff}
      >
        <Column gap={4} class="rin-gb-page">
          <Row align="center" justify="between" gap={3} wrap class="rin-gb-header">
            <Row align="baseline" gap={3} wrap class="rin-gb-heading">
              <Text as="h1" size="xl" weight="bold">
                {copy.title}
              </Text>
              <Text size="xs" tone="muted" class="rin-gb-count" data-gb-count="true">
                {formatTemplate(copy.countLabel, { count: data.total })}
              </Text>
            </Row>

            <Row align="center" gap={2} class="rin-gb-toolbar-actions">
              <button
                type="button"
                class="rin-gb-toggle-btn"
                data-gb-danmaku-toggle="true"
                aria-pressed={data.danmakuEnabled ? "true" : "false"}
                aria-label={copy.danmakuAria}
              >
                <Icon icon={Sparkles} size={14} />
                <span data-gb-danmaku-label="true">
                  {data.danmakuEnabled ? copy.danmakuOn : copy.danmakuOff}
                </span>
              </button>
              <button
                type="button"
                class="rin-gb-write-btn"
                data-gb-open-composer="true"
              >
                <Icon icon={MessageSquarePlus} size={14} />
                <span>{copy.writeButton}</span>
              </button>
            </Row>
          </Row>

          <div
            class="rin-gb-danmaku"
            data-gb-danmaku="true"
            aria-label="Danmaku notes"
            hidden={!data.danmakuEnabled || data.items.length === 0 ? true : undefined}
          >
            <div
              class="rin-gb-danmaku-track"
              data-gb-danmaku-track="true"
              data-static={data.items.length < 3 ? "true" : "false"}
            >
              {data.items.slice(0, 12).map((item) => (
                <span key={`dm-${item.id}`} class="rin-gb-danmaku-pill">
                  <span class="rin-gb-danmaku-emoji" aria-hidden="true">
                    {getMoodEmoji(item.mood)}
                  </span>
                  <span class="rin-gb-danmaku-text">
                    {`${item.authorName}: ${item.content.slice(0, 48)}`}
                  </span>
                </span>
              ))}
              {data.items.length >= 3
                ? data.items.slice(0, 12).map((item) => (
                    <span
                      key={`dm-dup-${item.id}`}
                      class="rin-gb-danmaku-pill"
                      aria-hidden="true"
                    >
                      <span class="rin-gb-danmaku-emoji" aria-hidden="true">
                        {getMoodEmoji(item.mood)}
                      </span>
                      <span class="rin-gb-danmaku-text">
                        {`${item.authorName}: ${item.content.slice(0, 48)}`}
                      </span>
                    </span>
                  ))
                : null}
            </div>
          </div>

          <div data-gb-list="true">
            {data.items.length === 0 ? (
              <Surface variant="bordered" padding="lg" class="rin-gb-empty">
                <Column gap={2} align="center">
                  <Text size="md" weight="medium">
                    {copy.emptyTitle}
                  </Text>
                  <Text size="sm" tone="muted">
                    {copy.emptyDesc}
                  </Text>
                </Column>
              </Surface>
            ) : (
              <div class="rin-gb-grid">
                {data.items.map((item) => {
                  const safeUrl = sanitizeHttpUrl(item.authorUrl);
                  const safeAvatar = sanitizeHttpUrl(item.avatarUrl) || null;
                  const moodEmoji = getMoodEmoji(item.mood);
                  return (
                    <article
                      key={item.id}
                      class="rin-gb-card"
                      data-pinned={item.isPinned ? "true" : undefined}
                    >
                      <Row align="start" justify="between" gap={2} class="rin-gb-card-head">
                        <Row align="center" gap={2} class="rin-gb-author-wrap">
                          <span class="rin-gb-avatar-slot">
                            <Avatar
                              src={safeAvatar}
                              name={getAuthorInitial(item.authorName)}
                              alt={item.authorName}
                              size="sm"
                            />
                          </span>
                          <Column gap={0} class="rin-gb-author-meta">
                            <Row align="center" gap={1} class="rin-gb-author-line">
                              {safeUrl ? (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer ugc"
                                  class="rin-gb-author-link"
                                >
                                  <span class="rin-gb-author-name">{item.authorName}</span>
                                  <Icon icon={ExternalLink} size={11} class="rin-gb-ext-icon" />
                                </a>
                              ) : (
                                <span class="rin-gb-author-name">{item.authorName}</span>
                              )}
                            </Row>
                            <time datetime={item.createdAt} class="rin-gb-date">
                              {formatDate(item.createdAt)}
                            </time>
                          </Column>
                        </Row>

                        <Row align="center" gap={1} class="rin-gb-stickers">
                          {item.isPinned ? (
                            <span class="rin-gb-pin-badge" title={copy.pinnedBadge}>
                              <Icon icon={Pin} size={11} />
                              <span>{copy.pinnedBadge}</span>
                            </span>
                          ) : null}
                          <span class="rin-gb-mood" aria-label={item.mood} title={item.mood}>
                            {moodEmoji}
                          </span>
                        </Row>
                      </Row>

                      <p class="rin-gb-content">{item.content}</p>

                      {item.ownerReply ? (
                        <div class="rin-gb-reply">
                          <Row align="center" justify="between" gap={2} class="rin-gb-reply-head">
                            <span class="rin-gb-reply-label">{copy.ownerReplyLabel}</span>
                            {item.repliedAt ? (
                              <time datetime={item.repliedAt} class="rin-gb-reply-date">
                                {formatDate(item.repliedAt)}
                              </time>
                            ) : null}
                          </Row>
                          <p class="rin-gb-reply-text">{item.ownerReply}</p>
                        </div>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <nav
            aria-label="Pagination"
            class="rin-gb-pagination"
            data-gb-pagination="true"
            hidden={totalPages <= 1 ? true : undefined}
          >
            {totalPages > 1 ? (
              <div class="rin-gb-pagination-bar">
                {data.page > 1 ? (
                  <a
                    href={buildGuestbookHref(data.page - 1, locale, defaultLocale)}
                    rel="prev"
                    class="rin-gb-page-link rin-gb-page-prev"
                    data-gb-page={String(data.page - 1)}
                  >
                    {copy.prevPage}
                  </a>
                ) : null}
                <Text size="xs" tone="muted" class="rin-gb-page-info">
                  {formatTemplate(copy.pageInfo, { page: data.page, totalPages })}
                </Text>
                {data.page < totalPages ? (
                  <a
                    href={buildGuestbookHref(data.page + 1, locale, defaultLocale)}
                    rel="next"
                    class="rin-gb-page-link rin-gb-page-next"
                    data-gb-page={String(data.page + 1)}
                  >
                    {copy.nextPage}
                  </a>
                ) : null}
              </div>
            ) : null}
          </nav>

          {islandNode ?? null}
        </Column>
      </div>
    </Container>
  );
}
