import { getMoodEmoji, type GuestbookPublicMessageDTO } from "./lib/types.ts";
import { getAuthorInitial, sanitizeHttpUrl } from "./lib/url-and-hash.ts";

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
  data?: Record<string, string>,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  if (data) for (const [k, v] of Object.entries(data)) node.dataset[k] = v;
  return node;
}

export function appendAll(parent: Node, ...children: Node[]): void {
  for (const child of children) parent.appendChild(child);
}

const fmtDate = (iso: string) =>
  Number.isNaN(Date.parse(iso)) ? iso.slice(0, 10) : new Date(iso).toISOString().slice(0, 10);

export function buildGuestbookCard(
  item: GuestbookPublicMessageDTO,
  pinnedLabel: string,
  replyLabel: string,
): HTMLElement {
  const card = el("article", "rin-gb-card");
  if (item.isPinned) card.dataset.pinned = "true";

  const head = el("div", "rin-row rin-gb-card-head", undefined, {
    align: "start",
    justify: "between",
    gap: "2",
  });
  const authorWrap = el("div", "rin-row rin-gb-author-wrap", undefined, {
    align: "center",
    gap: "2",
  });
  const avatarSlot = el("span", "rin-gb-avatar-slot");
  const avatar = el("span", "rin-avatar", undefined, { size: "sm" });
  const safeAvatar = sanitizeHttpUrl(item.avatarUrl);
  if (safeAvatar) {
    const img = el("img", "rin-image", undefined, { size: "xs" });
    img.src = safeAvatar;
    img.alt = item.authorName;
    img.loading = "lazy";
    avatar.appendChild(img);
  } else {
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = getAuthorInitial(item.authorName);
  }
  avatarSlot.appendChild(avatar);

  const metaCol = el("div", "rin-column rin-gb-author-meta", undefined, { gap: "0" });
  const authorLine = el("div", "rin-row rin-gb-author-line", undefined, {
    align: "center",
    gap: "1",
  });
  const safeUrl = sanitizeHttpUrl(item.authorUrl);
  if (safeUrl) {
    const link = el("a", "rin-gb-author-link");
    link.href = safeUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer ugc";
    link.appendChild(el("span", "rin-gb-author-name", item.authorName));
    const ext = el("span", "rin-gb-ext-icon", "↗");
    ext.setAttribute("aria-hidden", "true");
    link.appendChild(ext);
    authorLine.appendChild(link);
  } else {
    authorLine.appendChild(el("span", "rin-gb-author-name", item.authorName));
  }
  const time = el("time", "rin-gb-date", fmtDate(item.createdAt));
  time.dateTime = item.createdAt;
  appendAll(metaCol, authorLine, time);
  appendAll(authorWrap, avatarSlot, metaCol);

  const stickers = el("div", "rin-row rin-gb-stickers", undefined, { align: "center", gap: "1" });
  if (item.isPinned) {
    const badge = el("span", "rin-gb-pin-badge");
    badge.title = pinnedLabel;
    badge.textContent = pinnedLabel;
    stickers.appendChild(badge);
  }
  const mood = el("span", "rin-gb-mood", getMoodEmoji(item.mood));
  mood.setAttribute("aria-label", item.mood);
  mood.title = item.mood;
  stickers.appendChild(mood);

  appendAll(head, authorWrap, stickers);
  appendAll(card, head, el("p", "rin-gb-content", item.content));

  if (item.ownerReply) {
    const reply = el("div", "rin-gb-reply");
    const rHead = el("div", "rin-row rin-gb-reply-head", undefined, {
      align: "center",
      justify: "between",
      gap: "2",
    });
    rHead.appendChild(el("span", "rin-gb-reply-label", replyLabel));
    if (item.repliedAt) {
      const rTime = el("time", "rin-gb-reply-date", fmtDate(item.repliedAt));
      rTime.dateTime = item.repliedAt;
      rHead.appendChild(rTime);
    }
    appendAll(reply, rHead, el("p", "rin-gb-reply-text", item.ownerReply));
    card.appendChild(reply);
  }

  return card;
}
