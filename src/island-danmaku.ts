import { appendAll, el } from "./island-card.ts";
import { DANMAKU_SAMPLE_SIZE, type GuestbookPublicMessageDTO, getMoodEmoji } from "./lib/types.ts";

export interface DanmakuEngine {
  setItems(items: GuestbookPublicMessageDTO[]): void;
  setEnabled(enabled: boolean): void;
  launchImmediate(item: GuestbookPublicMessageDTO): void;
  clear(): void;
  destroy(): void;
}

const DESKTOP_LANES = ["6%", "30%", "54%", "78%"] as const;
const MOBILE_LANES = ["10%", "42%", "74%"] as const;
const MOBILE_BREAKPOINT_PX = 640;

const MAX_ACTIVE_BULLETS = 12;
const MIN_DURATION_MS = 11_000;
const MAX_DURATION_MS = 17_000;
const SPAWN_INTERVAL_MS = 1_450;
const RESUME_DELAY_MS = 700;
const SAFETY_TIMEOUT_PAD_MS = 2_500;
const HOVER_RECHECK_MS = 1_000;
const MIN_LANE_GAP_MS = 500;
const BULLET_EXIT_MARGIN_PX = 48;
const MAX_CONTENT_CHARS = 48;

function truncateBulletText(content: string): string {
  const normalized = content.replace(/\s+/g, " ").trim();
  if (normalized.length <= MAX_CONTENT_CHARS) return normalized;
  return `${normalized.slice(0, MAX_CONTENT_CHARS - 1)}…`;
}

function getLanePositions(): readonly string[] {
  const width =
    typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth > 0
      ? window.innerWidth
      : 1280;
  return width < MOBILE_BREAKPOINT_PX ? MOBILE_LANES : DESKTOP_LANES;
}

function estimateBulletWidth(authorName: string, text: string): number {
  let px = 72;
  const combined = `${authorName}${text}`;
  for (let i = 0; i < combined.length; i += 1) {
    px += combined.charCodeAt(i) > 0xff ? 13 : 8;
  }
  return Math.min(440, px);
}

function buildBulletElement(
  item: GuestbookPublicMessageDTO,
  top: string,
  durationMs: number,
): HTMLElement {
  const bullet = el("span", "rin-gb-danmaku-bullet");
  bullet.style.top = top;
  bullet.style.animationDuration = `${durationMs}ms`;

  const emoji = el("span", "rin-gb-danmaku-emoji", getMoodEmoji(item.mood));
  emoji.setAttribute("aria-hidden", "true");
  const author = el("span", "rin-gb-danmaku-author", item.authorName);
  const text = el("span", "rin-gb-danmaku-text", truncateBulletText(item.content));

  appendAll(bullet, emoji, author, text);
  return bullet;
}

export function createDanmakuEngine(stageEl: HTMLElement): DanmakuEngine {
  const laneBusyUntil = [0, 0, 0, 0];
  const active = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

  const reducedMotionQuery =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  let enabled = !stageEl.hidden;
  let destroyed = false;
  let items: GuestbookPublicMessageDTO[] = [];
  let cursor = 0;
  let lastLane = -1;
  let spawnTimer: ReturnType<typeof setTimeout> | null = null;

  const isReducedMotion = () => Boolean(reducedMotionQuery?.matches);
  const isPageHidden = () => typeof document !== "undefined" && Boolean(document.hidden);

  const syncVisibility = () => {
    stageEl.hidden = destroyed || !enabled || isReducedMotion();
  };

  const stopLoop = () => {
    if (spawnTimer !== null) {
      clearTimeout(spawnTimer);
      spawnTimer = null;
    }
  };

  const removeBullet = (node: HTMLElement) => {
    const timer = active.get(node);
    if (timer !== undefined) {
      clearTimeout(timer);
      active.delete(node);
    }
    node.remove();
  };

  const clear = () => {
    for (const [node, timer] of active.entries()) {
      clearTimeout(timer);
      node.remove();
    }
    active.clear();
    stageEl.replaceChildren();
    laneBusyUntil.fill(0);
    lastLane = -1;
  };

  const scheduleRemoval = (node: HTMLElement, delayMs: number): ReturnType<typeof setTimeout> =>
    setTimeout(() => {
      if (!destroyed && typeof node.matches === "function" && node.matches(":hover")) {
        active.set(node, scheduleRemoval(node, HOVER_RECHECK_MS));
        return;
      }
      removeBullet(node);
    }, delayMs);

  const pickLane = (now: number, laneCount: number, allowBusy: boolean): number => {
    for (let offset = 1; offset <= laneCount; offset += 1) {
      const idx = (lastLane + offset) % laneCount;
      if ((laneBusyUntil[idx] ?? 0) <= now) {
        return idx;
      }
    }
    if (!allowBusy) return -1;

    let bestIdx = 0;
    let earliest = laneBusyUntil[0] ?? 0;
    for (let idx = 1; idx < laneCount; idx += 1) {
      const until = laneBusyUntil[idx] ?? 0;
      if (until < earliest) {
        earliest = until;
        bestIdx = idx;
      }
    }
    return bestIdx;
  };

  const spawnBullet = (item: GuestbookPublicMessageDTO, force = false): boolean => {
    if (destroyed || !enabled || isReducedMotion() || isPageHidden()) return false;
    if (!force && active.size >= MAX_ACTIVE_BULLETS) return false;

    const lanes = getLanePositions();
    const now = Date.now();
    const laneIdx = pickLane(now, lanes.length, force);
    if (laneIdx === -1) return false;

    if (active.size >= MAX_ACTIVE_BULLETS) {
      const oldest = active.keys().next().value;
      if (oldest) removeBullet(oldest);
    }

    const durationMs =
      MIN_DURATION_MS + Math.floor(Math.random() * (MAX_DURATION_MS - MIN_DURATION_MS + 1));
    const top = lanes[laneIdx] ?? DESKTOP_LANES[0];
    const node = buildBulletElement(item, top, durationMs);
    stageEl.appendChild(node);

    const vw = Math.max(
      320,
      typeof window !== "undefined" &&
        typeof window.innerWidth === "number" &&
        window.innerWidth > 0
        ? window.innerWidth
        : 1280,
    );
    const measured =
      node.offsetWidth > 0
        ? node.offsetWidth
        : estimateBulletWidth(item.authorName, truncateBulletText(item.content));
    const totalDist = vw + measured + BULLET_EXIT_MARGIN_PX;
    const clearMs = Math.ceil((durationMs * (measured + BULLET_EXIT_MARGIN_PX)) / totalDist);
    const cooldownMs = Math.max(
      clearMs + MIN_LANE_GAP_MS,
      durationMs - MIN_DURATION_MS + MIN_LANE_GAP_MS,
    );
    laneBusyUntil[laneIdx] = now + cooldownMs;
    lastLane = laneIdx;

    node.addEventListener("animationend", () => removeBullet(node), { once: true });
    active.set(node, scheduleRemoval(node, durationMs + SAFETY_TIMEOUT_PAD_MS));
    return true;
  };

  const spawnNext = () => {
    const item = items[cursor % items.length];
    if (item && spawnBullet(item, false)) {
      cursor = (cursor + 1) % items.length;
    }
  };

  const tick = () => {
    spawnTimer = null;
    if (destroyed || !enabled || isReducedMotion() || isPageHidden() || items.length === 0) return;
    spawnNext();
    spawnTimer = setTimeout(tick, SPAWN_INTERVAL_MS);
  };

  const ensureLoop = (delayMs = SPAWN_INTERVAL_MS) => {
    if (
      spawnTimer !== null ||
      destroyed ||
      !enabled ||
      isReducedMotion() ||
      isPageHidden() ||
      items.length === 0
    ) {
      return;
    }
    spawnTimer = setTimeout(tick, delayMs);
  };

  const resumeIfActive = (spawnImmediately = false) => {
    if (destroyed || !enabled || isReducedMotion() || isPageHidden() || items.length === 0) return;
    if (spawnImmediately && active.size === 0) spawnNext();
    ensureLoop(spawnImmediately ? SPAWN_INTERVAL_MS : RESUME_DELAY_MS);
  };

  const onVisibilityChange = () => {
    if (isPageHidden()) stopLoop();
    else resumeIfActive(false);
  };

  const onReducedMotionChange = () => {
    syncVisibility();
    if (isReducedMotion()) {
      stopLoop();
      clear();
    } else {
      resumeIfActive(false);
    }
  };

  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  reducedMotionQuery?.addEventListener?.("change", onReducedMotionChange);
  syncVisibility();

  return {
    setItems(nextItems) {
      if (destroyed) return;
      items = nextItems.slice(0, DANMAKU_SAMPLE_SIZE);
      cursor = items.length > 0 ? cursor % items.length : 0;
      if (items.length === 0) stopLoop();
      else resumeIfActive(true);
    },
    setEnabled(nextEnabled) {
      if (destroyed) return;
      enabled = nextEnabled;
      syncVisibility();
      if (!enabled) {
        stopLoop();
        clear();
      } else {
        resumeIfActive(true);
      }
    },
    launchImmediate(item) {
      if (destroyed || !enabled || isReducedMotion()) return;
      spawnBullet(item, true);
    },
    clear,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      clear();
      syncVisibility();
      if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      reducedMotionQuery?.removeEventListener?.("change", onReducedMotionChange);
    },
  };
}
