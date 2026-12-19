import { getGuestbookCopy } from "./i18n/public.ts";
import { appendAll, buildGuestbookCard, el } from "./island-card.ts";
import { openGuestbookComposer } from "./island-composer.ts";
import { DANMAKU_SAMPLE_SIZE, getMoodEmoji, type GuestbookPublicMessageDTO } from "./lib/types.ts";

export interface GuestbookIslandProps {
  page?: number;
  pageSize?: number;
  locale?: string;
  turnstileSiteKey?: string;
}

interface MessagesResponse {
  items: GuestbookPublicMessageDTO[];
  total: number;
  page: number;
  pageSize: number;
  danmakuEnabled: boolean;
}

const fmtTpl = (tpl: string, vars: Record<string, string | number>) =>
  tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
const parsePosInt = (raw: string | null | undefined) => {
  const n = Number(raw);
  return raw && Number.isSafeInteger(n) && n > 0 ? n : null;
};
const isPlainLeftClick = (e: MouseEvent) =>
  !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0;

function buildHref(prefix: string, page: number): string {
  const p = Number.isSafeInteger(page) && page > 1 ? page : 1;
  return p > 1 ? `${prefix}/guestbook/page/${p}` : `${prefix}/guestbook`;
}

export async function mountGuestbookIsland(
  root: HTMLElement,
  props: GuestbookIslandProps,
): Promise<void> {
  const container =
    root.closest<HTMLElement>("[data-gb-root]") ??
    document.querySelector<HTMLElement>("[data-gb-root]");
  if (!container) return;

  const listEl = container.querySelector<HTMLElement>("[data-gb-list]");
  const countEl = container.querySelector<HTMLElement>("[data-gb-count]");
  const paginationEl = container.querySelector<HTMLElement>("[data-gb-pagination]");
  const danmakuEl = container.querySelector<HTMLElement>("[data-gb-danmaku]");
  const danmakuTrack = container.querySelector<HTMLElement>("[data-gb-danmaku-track]");
  const danmakuToggle = container.querySelector<HTMLButtonElement>("[data-gb-danmaku-toggle]");
  const danmakuLabel = container.querySelector<HTMLElement>("[data-gb-danmaku-label]");
  const openComposerBtn = container.querySelector<HTMLButtonElement>("[data-gb-open-composer]");
  if (!listEl) return;

  const ds = container.dataset;
  const locale = props.locale || ds.gbLocale || "zh-CN";
  const copy = getGuestbookCopy(locale);
  const prefix = ds.gbLocalePrefix ?? "";
  const turnstileSiteKey = props.turnstileSiteKey || ds.gbTurnstileKey || "";
  const pageSize = Math.min(50, Math.max(1, props.pageSize ?? parsePosInt(ds.gbPageSize) ?? 18));

  let currentPage = parsePosInt(ds.gbPage) ?? props.page ?? 1;
  let currentTotal = Number(ds.gbTotal ?? "0") || 0;
  let danmakuOn = ds.gbDanmakuEnabled !== "false";
  let userToggledDanmaku = false;
  let hasFetched = false;
  let currentItems: GuestbookPublicMessageDTO[] = [];
  let controller: AbortController | null = null;

  const syncDanmaku = (items: GuestbookPublicMessageDTO[], rebuild = true) => {
    if (danmakuToggle) danmakuToggle.setAttribute("aria-pressed", danmakuOn ? "true" : "false");
    if (danmakuLabel) {
      danmakuLabel.textContent = danmakuOn
        ? (ds.gbDanmakuOn ?? copy.danmakuOn)
        : (ds.gbDanmakuOff ?? copy.danmakuOff);
    }
    if (!danmakuEl || !danmakuTrack) return;
    if (!rebuild && !hasFetched) {
      danmakuEl.hidden = !danmakuOn || danmakuTrack.childElementCount === 0;
      return;
    }
    const sample = items.slice(0, DANMAKU_SAMPLE_SIZE);
    if (!danmakuOn || sample.length === 0) {
      danmakuEl.hidden = true;
      return;
    }
    danmakuEl.hidden = false;
    const makePill = (item: GuestbookPublicMessageDTO, decorative = false) => {
      const pill = el("span", "rin-gb-danmaku-pill");
      if (decorative) pill.setAttribute("aria-hidden", "true");
      const emoji = el("span", "rin-gb-danmaku-emoji", getMoodEmoji(item.mood));
      emoji.setAttribute("aria-hidden", "true");
      appendAll(
        pill,
        emoji,
        el("span", "rin-gb-danmaku-text", `${item.authorName}: ${item.content.slice(0, 48)}`),
      );
      return pill;
    };
    const shouldAnimate = sample.length >= 3;
    danmakuTrack.dataset.static = shouldAnimate ? "false" : "true";
    const nodes = sample.map((item) => makePill(item));
    if (shouldAnimate) {
      for (const item of sample) nodes.push(makePill(item, true));
    }
    danmakuTrack.replaceChildren(...nodes);
  };

  const renderList = (items: GuestbookPublicMessageDTO[]) => {
    if (items.length === 0) {
      const box = el("div", "rin-surface rin-gb-empty", undefined, {
        variant: "bordered",
        padding: "lg",
      });
      const col = el("div", "rin-column", undefined, { gap: "2", align: "center" });
      col.appendChild(
        el("span", "rin-text", ds.gbEmptyTitle ?? copy.emptyTitle, {
          size: "md",
          weight: "medium",
        }),
      );
      col.appendChild(
        el("span", "rin-text", ds.gbEmptyDesc ?? copy.emptyDesc, { size: "sm", tone: "muted" }),
      );
      box.appendChild(col);
      listEl.replaceChildren(box);
      return;
    }
    const grid = el("div", "rin-gb-grid");
    const pinnedLabel = ds.gbPinnedLabel ?? copy.pinnedBadge;
    const replyLabel = ds.gbReplyLabel ?? copy.ownerReplyLabel;
    for (const item of items) grid.appendChild(buildGuestbookCard(item, pinnedLabel, replyLabel));
    listEl.replaceChildren(grid);
  };

  const renderPagination = (page: number, total: number) => {
    if (!paginationEl) return;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    if (totalPages <= 1) {
      paginationEl.hidden = true;
      paginationEl.replaceChildren();
      return;
    }
    paginationEl.hidden = false;
    const bar = el("div", "rin-gb-pagination-bar");
    if (page > 1) {
      const prev = el(
        "a",
        "rin-gb-page-link rin-gb-page-prev",
        ds.gbPrevLabel ?? copy.prevPage,
        { gbPage: String(page - 1) },
      );
      prev.href = buildHref(prefix, page - 1);
      prev.rel = "prev";
      bar.appendChild(prev);
    }
    bar.appendChild(
      el(
        "span",
        "rin-text rin-gb-page-info",
        fmtTpl(ds.gbPageInfo ?? copy.pageInfo, { page, totalPages }),
        { size: "xs", tone: "muted" },
      ),
    );
    if (page < totalPages) {
      const next = el(
        "a",
        "rin-gb-page-link rin-gb-page-next",
        ds.gbNextLabel ?? copy.nextPage,
        { gbPage: String(page + 1) },
      );
      next.href = buildHref(prefix, page + 1);
      next.rel = "next";
      bar.appendChild(next);
    }
    paginationEl.replaceChildren(bar);
  };

  const loadPage = async (page: number, mode: "push" | "none", fallback?: string) => {
    controller?.abort();
    const active = new AbortController();
    controller = active;
    ds.gbLoading = "true";
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      const res = await fetch(`/api/v1/guestbook/messages?${qs.toString()}`, {
        signal: active.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as MessagesResponse;
      if (active.signal.aborted) return;
      hasFetched = true;
      currentPage = data.page;
      currentTotal = data.total;
      currentItems = data.items;
      ds.gbPage = String(data.page);
      ds.gbTotal = String(data.total);
      if (!userToggledDanmaku) danmakuOn = Boolean(data.danmakuEnabled);
      if (countEl) {
        countEl.textContent = fmtTpl(ds.gbCountTpl ?? copy.countLabel, { count: data.total });
      }
      renderList(data.items);
      syncDanmaku(data.items, true);
      renderPagination(data.page, data.total);
      if (mode === "push") {
        window.history.pushState({ page: data.page }, "", buildHref(prefix, data.page));
      }
    } catch {
      if (!active.signal.aborted && fallback) window.location.assign(fallback);
    } finally {
      if (controller === active) delete ds.gbLoading;
    }
  };

  danmakuToggle?.addEventListener("click", () => {
    userToggledDanmaku = true;
    danmakuOn = !danmakuOn;
    ds.gbDanmakuEnabled = danmakuOn ? "true" : "false";
    syncDanmaku(currentItems, hasFetched);
  });

  openComposerBtn?.addEventListener("click", () => {
    openGuestbookComposer({
      copy,
      turnstileSiteKey,
      onApproved(item) {
        currentTotal += 1;
        if (currentPage === 1) {
          currentItems = [item, ...currentItems].slice(0, pageSize);
          renderList(currentItems);
          syncDanmaku(currentItems, true);
          renderPagination(1, currentTotal);
          if (countEl) {
            countEl.textContent = fmtTpl(ds.gbCountTpl ?? copy.countLabel, { count: currentTotal });
          }
        } else {
          void loadPage(1, "push");
        }
      },
    });
  });

  paginationEl?.addEventListener("click", (event) => {
    const link = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>(
      "a[data-gb-page]",
    );
    if (!link || !isPlainLeftClick(event)) return;
    const nextPage = parsePosInt(link.dataset.gbPage);
    if (!nextPage) return;
    event.preventDefault();
    void loadPage(nextPage, "push", link.href);
    container.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  window.addEventListener("popstate", () => {
    const pm = /\/guestbook\/page\/([1-9]\d*)$/.exec(window.location.pathname);
    const nextPage = parsePosInt(pm?.[1]) ?? 1;
    if (nextPage !== currentPage) void loadPage(nextPage, "none");
  });

  await loadPage(currentPage, "none");
}

export const mount = mountGuestbookIsland;
export default mountGuestbookIsland;
