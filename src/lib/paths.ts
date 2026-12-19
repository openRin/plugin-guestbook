import type { SupportedLocale } from "@openrin/contracts/lite";
import { buildLocalizedPath, normalizeLocaleTag } from "@openrin/i18n/routing";

const GUESTBOOK_PAGE_RE = /^\/guestbook\/page\/([1-9]\d*)$/;

export function localizeGuestbookPath(
  path: string,
  locale?: string,
  defaultLocale?: string,
): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  if (!locale || !defaultLocale || locale === defaultLocale) {
    return cleanPath;
  }
  const normalizedLocale = normalizeLocaleTag(locale);
  const normalizedDefault = normalizeLocaleTag(defaultLocale);
  if (normalizedLocale && normalizedDefault) {
    return buildLocalizedPath(cleanPath, normalizedLocale, normalizedDefault);
  }
  if (locale.toLowerCase() === defaultLocale.toLowerCase()) {
    return cleanPath;
  }
  return `/${locale.trim().toLowerCase()}${cleanPath}`;
}

export function getLocalePrefix(locale?: string, defaultLocale?: string): string {
  const localized = localizeGuestbookPath("/guestbook", locale, defaultLocale);
  if (localized === "/guestbook") return "";
  return localized.endsWith("/guestbook") ? localized.slice(0, -"/guestbook".length) : "";
}

export function buildGuestbookHref(
  page: number,
  locale?: string,
  defaultLocale?: string,
): string {
  const safePage = Number.isSafeInteger(page) && page > 1 ? page : 1;
  const base = safePage > 1 ? `/guestbook/page/${safePage}` : "/guestbook";
  return localizeGuestbookPath(base, locale, defaultLocale);
}

export function matchGuestbookPath(path: string): Record<string, string> | null {
  if (path === "/guestbook") return { page: "1" };
  const match = GUESTBOOK_PAGE_RE.exec(path);
  if (match?.[1]) return { page: match[1] };
  return null;
}

export function buildMirrorPathsForLocales(
  totalPages: number,
  locales?: readonly string[],
  defaultLocale = "zh-CN",
): string[] {
  const rawLocales = locales && locales.length > 0 ? locales : [defaultLocale];
  const paths = new Set<string>();
  const normalizedDefault = normalizeLocaleTag(defaultLocale);

  for (const loc of rawLocales) {
    const normalizedLoc = normalizeLocaleTag(loc);
    const build = (p: string): string => {
      if (normalizedLoc && normalizedDefault) {
        return buildLocalizedPath(
          p,
          normalizedLoc as SupportedLocale,
          normalizedDefault as SupportedLocale,
        );
      }
      return localizeGuestbookPath(p, loc, defaultLocale);
    };
    paths.add(build("/guestbook"));
    for (let page = 2; page <= totalPages; page += 1) {
      paths.add(build(`/guestbook/page/${page}`));
    }
  }
  return [...paths];
}
