import { createDialog, createTurnstileWidget, showToast } from "@openrin/ui/dom";
import type { GuestbookPublicCopy } from "./i18n/public.ts";
import {
  GUESTBOOK_MOODS,
  type GuestbookMood,
  type GuestbookPublicMessageDTO,
} from "./lib/types.ts";

interface SubmitResponse {
  item?: GuestbookPublicMessageDTO;
  status?: "approved" | "pending";
  code?: string;
  retryAfterSeconds?: number;
  message?: string;
}

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function appendAll(parent: Node, ...children: Node[]): void {
  for (const child of children) parent.appendChild(child);
}

export function openGuestbookComposer(opts: {
  copy: GuestbookPublicCopy;
  turnstileSiteKey: string;
  onApproved: (item: GuestbookPublicMessageDTO) => void;
}): void {
  const { copy, turnstileSiteKey, onApproved } = opts;
  let selectedMood: GuestbookMood = "sparkle";
  let turnstileToken = "";
  let submitting = false;
  let turnstileHandle: ReturnType<typeof createTurnstileWidget> | null = null;

  const form = makeEl("form", "rin-gb-form");
  form.noValidate = true;

  const nameGroup = makeEl("div", "rin-gb-field");
  const nameLabel = makeEl("label", "rin-gb-label", copy.fieldName);
  nameLabel.htmlFor = "gb-author-name";
  const nameInput = makeEl("input", "rin-gb-input");
  nameInput.id = "gb-author-name";
  nameInput.type = "text";
  nameInput.autocomplete = "name";
  nameInput.maxLength = 40;
  nameInput.required = true;
  nameInput.placeholder = copy.fieldNamePlaceholder;
  appendAll(nameGroup, nameLabel, nameInput);

  const row = makeEl("div", "rin-gb-field-row");
  const emailGroup = makeEl("div", "rin-gb-field");
  const emailLabel = makeEl("label", "rin-gb-label", copy.fieldEmail);
  emailLabel.htmlFor = "gb-author-email";
  const emailInput = makeEl("input", "rin-gb-input");
  emailInput.id = "gb-author-email";
  emailInput.type = "email";
  emailInput.autocomplete = "email";
  emailInput.maxLength = 160;
  emailInput.placeholder = copy.fieldEmailPlaceholder;
  emailInput.setAttribute("aria-describedby", "gb-author-email-hint");
  const emailHint = makeEl("span", "rin-gb-field-hint", copy.fieldEmailHint);
  emailHint.id = "gb-author-email-hint";
  appendAll(emailGroup, emailLabel, emailInput, emailHint);

  const urlGroup = makeEl("div", "rin-gb-field");
  const urlLabel = makeEl("label", "rin-gb-label", copy.fieldUrl);
  urlLabel.htmlFor = "gb-author-url";
  const urlInput = makeEl("input", "rin-gb-input");
  urlInput.id = "gb-author-url";
  urlInput.type = "url";
  urlInput.setAttribute("autocomplete", "url");
  urlInput.maxLength = 300;
  urlInput.placeholder = copy.fieldUrlPlaceholder;
  appendAll(urlGroup, urlLabel, urlInput);
  appendAll(row, emailGroup, urlGroup);

  const moodGroup = makeEl("div", "rin-gb-field");
  moodGroup.appendChild(makeEl("span", "rin-gb-label", copy.fieldMood));
  const moodRow = makeEl("div", "rin-gb-mood-picker");
  const moodButtons: HTMLButtonElement[] = [];
  for (const mood of GUESTBOOK_MOODS) {
    const btn = makeEl("button", "rin-gb-mood-btn", mood.emoji);
    btn.type = "button";
    btn.dataset.mood = mood.id;
    btn.setAttribute("aria-label", mood.id);
    btn.setAttribute("aria-pressed", mood.id === selectedMood ? "true" : "false");
    btn.addEventListener("click", () => {
      selectedMood = mood.id;
      for (const other of moodButtons) {
        other.setAttribute("aria-pressed", other.dataset.mood === selectedMood ? "true" : "false");
      }
    });
    moodButtons.push(btn);
    moodRow.appendChild(btn);
  }
  moodGroup.appendChild(moodRow);

  const contentGroup = makeEl("div", "rin-gb-field");
  const contentLabel = makeEl("label", "rin-gb-label", copy.fieldContent);
  contentLabel.htmlFor = "gb-content";
  const contentInput = makeEl("textarea", "rin-gb-textarea");
  contentInput.id = "gb-content";
  contentInput.rows = 4;
  contentInput.maxLength = 500;
  contentInput.required = true;
  contentInput.placeholder = copy.fieldContentPlaceholder;
  appendAll(contentGroup, contentLabel, contentInput);

  const turnstileSlot = makeEl("div", "rin-gb-turnstile-slot");

  const actions = makeEl("div", "rin-gb-form-actions");
  const cancelBtn = makeEl("button", "rin-gb-btn-secondary", copy.cancelLabel);
  cancelBtn.type = "button";
  const submitBtn = makeEl("button", "rin-gb-btn-primary", copy.submitLabel);
  submitBtn.type = "submit";
  appendAll(actions, cancelBtn, submitBtn);

  appendAll(form, nameGroup, row, moodGroup, contentGroup, turnstileSlot, actions);

  const dialog = createDialog({
    title: copy.modalTitle,
    size: "md",
    body: form,
    onClose() {
      turnstileHandle?.destroy();
      turnstileHandle = null;
    },
  });

  cancelBtn.addEventListener("click", () => dialog.close());

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting) return;
    const authorName = nameInput.value.trim();
    const authorEmail = emailInput.value.trim();
    const authorUrl = urlInput.value.trim();
    const content = contentInput.value.trim();

    if (!authorName || !content) {
      showToast(copy.submitError, "error");
      return;
    }
    if (authorUrl && !/^https?:\/\//i.test(authorUrl)) {
      showToast(copy.submitError, "error");
      return;
    }
    if (turnstileSiteKey && !turnstileToken) {
      const handle = turnstileHandle as { ensureRendered?: () => void } | null;
      handle?.ensureRendered?.();
      showToast(copy.turnstileRequired, "error");
      return;
    }

    submitting = true;
    submitBtn.disabled = true;
    submitBtn.textContent = copy.submittingLabel;
    try {
      const res = await fetch("/api/v1/guestbook/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          authorName,
          authorEmail,
          authorUrl,
          mood: selectedMood,
          content,
          turnstileToken: turnstileToken || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as SubmitResponse;

      if (res.status === 429) {
        const secs = Math.max(1, Number(data.retryAfterSeconds ?? 30));
        showToast(copy.cooldownToast.replace("{seconds}", String(secs)), "error");
        turnstileHandle?.reset();
        return;
      }

      if (!res.ok) {
        showToast(copy.submitError, "error");
        turnstileHandle?.reset();
        return;
      }

      if (data.status === "pending") {
        showToast(copy.postedPending, "info");
      } else {
        showToast(copy.postedApproved, "success");
        if (data.item) onApproved(data.item);
      }
      dialog.close();
    } catch {
      showToast(copy.submitError, "error");
      turnstileHandle?.reset();
    } finally {
      submitting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = copy.submitLabel;
    }
  });

  dialog.open();
  if (turnstileSiteKey) {
    turnstileHandle = createTurnstileWidget(turnstileSiteKey, (token) => {
      turnstileToken = token;
    });
    turnstileSlot.replaceChildren(turnstileHandle.element);
  }
  nameInput.focus();
}
