/** @jsxImportSource @openrin/jsx */
import type { RinD1Database } from "@openrin/contracts";
import type { SsrNode } from "@openrin/jsx";
import { defineSsrPlugin, type SsrPageDefinition } from "@openrin/plugin-kernel/ssr";
import type { RinTheme, ThemeSiteViewModel } from "@openrin/theme-sdk";
import {
  getGuestbookCopy,
  getGuestbookNavLabel,
  registerGuestbookPublicI18n,
} from "./i18n/public.ts";
import { buildMirrorPathsForLocales, matchGuestbookPath } from "./lib/paths.ts";
import {
  DEFAULT_GUESTBOOK_SETTINGS,
  GUESTBOOK_PLUGIN_ID,
  MAX_MIRROR_PAGES,
  PUBLIC_PAGE_SIZE,
} from "./lib/types.ts";
import { isMissingGuestbookSchemaError } from "./migrations.ts";
import { countApprovedMessages, listPublicMessages } from "./server/repository.ts";
import { type GuestbookPageData, renderGuestbookContent } from "./ssr/guestbook-view.tsx";

export interface MirrorPathsContext {
  readonly db: RinD1Database;
  readonly locales?: readonly string[];
  readonly defaultLocale?: string;
}

export type MirrorableSsrPageDefinition<TData> = SsrPageDefinition<TData> & {
  readonly pluginId?: string;
  readonly mirrorPaths?: (ctx: MirrorPathsContext) => Promise<string[]>;
};

export async function buildGuestbookMirrorPaths(ctx: MirrorPathsContext): Promise<string[]> {
  let total: number;
  try {
    total = await countApprovedMessages(ctx.db);
  } catch (err) {
    if (!isMissingGuestbookSchemaError(err)) throw err;
    total = 0;
  }
  const totalPages = Math.min(
    MAX_MIRROR_PAGES,
    Math.max(1, Math.ceil(total / Math.max(1, PUBLIC_PAGE_SIZE))),
  );
  return buildMirrorPathsForLocales(totalPages, ctx.locales, ctx.defaultLocale ?? "zh-CN");
}

function resolveRequestedPage(url: URL, params: Record<string, string>): number {
  const paramPage = Number(params.page);
  if (Number.isSafeInteger(paramPage) && paramPage > 1) return paramPage;
  const queryPage = Number(url.searchParams.get("page") ?? "1");
  return Number.isSafeInteger(queryPage) && queryPage > 0 ? queryPage : 1;
}

export const guestbookSsrPlugin = defineSsrPlugin({
  id: GUESTBOOK_PLUGIN_ID,
  inject: { required: ["ssr"] },
  apply(ctx) {
    registerGuestbookPublicI18n();
    const ssr = ctx.require("ssr");

    ctx.onDispose(
      ssr.addNavItem(
        (site) => {
          const s = site as unknown as ThemeSiteViewModel;
          const locale = typeof s.locale === "string" ? s.locale : "zh-CN";
          return {
            id: GUESTBOOK_PLUGIN_ID,
            label: getGuestbookNavLabel(locale),
            labelKey: "nav.guestbook",
            path: "/guestbook",
            activePatterns: [/^\/guestbook(?:\/.*)?$/],
          };
        },
        { order: 40 },
      ),
    );

    const guestbookPageDef: MirrorableSsrPageDefinition<GuestbookPageData> = {
      id: GUESTBOOK_PLUGIN_ID,
      pluginId: GUESTBOOK_PLUGIN_ID,
      mirrorPaths: buildGuestbookMirrorPaths,
      match: matchGuestbookPath,
      async load({ db, url, preloadedSite }, params) {
        const page = resolveRequestedPage(url, params);
        let feed: Awaited<ReturnType<typeof listPublicMessages>>;
        try {
          feed = await listPublicMessages(db, { page, pageSize: PUBLIC_PAGE_SIZE });
        } catch (err) {
          if (!isMissingGuestbookSchemaError(err)) throw err;
          feed = {
            items: [],
            total: 0,
            page: 1,
            pageSize: PUBLIC_PAGE_SIZE,
            danmakuEnabled: DEFAULT_GUESTBOOK_SETTINGS.danmakuEnabled,
          };
        }
        return {
          data: {
            items: feed.items,
            total: feed.total,
            page: feed.page,
            pageSize: feed.pageSize,
            danmakuEnabled: feed.danmakuEnabled,
          },
          site: preloadedSite,
        };
      },
      render({ data, theme, site, render, slots, renderIsland }) {
        const t = theme as unknown as RinTheme;
        const s = site as unknown as ThemeSiteViewModel & {
          defaultLocale?: string;
          turnstileSiteKey?: string;
        };
        const pageData = data as GuestbookPageData;
        const locale = typeof s.locale === "string" ? s.locale : "zh-CN";
        const defaultLocale = typeof s.defaultLocale === "string" ? s.defaultLocale : locale;
        const copy = getGuestbookCopy(locale);
        const turnstileSiteKey = typeof s.turnstileSiteKey === "string" ? s.turnstileSiteKey : "";

        const islandNode = renderIsland({
          name: "guestbook:guestbook",
          hydrate: "idle",
          props: {
            page: pageData.page,
            pageSize: pageData.pageSize,
            locale,
            turnstileSiteKey,
          },
        }) as SsrNode;

        const content = renderGuestbookContent(
          { ...pageData, turnstileSiteKey },
          locale,
          islandNode,
          defaultLocale,
        );

        if (t.Layout) {
          const Layout = t.Layout;
          return (
            <Layout
              site={s}
              render={render as never}
              headerActions={slots.headerActions as never}
              title={copy.title}
            >
              {content as SsrNode}
            </Layout>
          );
        }
        return content;
      },
    };

    ctx.onDispose(ssr.addPage<GuestbookPageData>(guestbookPageDef));
  },
});

export default guestbookSsrPlugin;
