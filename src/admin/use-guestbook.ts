import { toastApiError, useAdminI18n } from "@openrin/admin-runtime";
import { confirmDialog, toast } from "@openrin/ui";
import { onMounted, ref } from "vue";
import {
  ADMIN_PAGE_SIZE,
  DEFAULT_GUESTBOOK_SETTINGS,
  type GuestbookAdminMessageDTO,
  type GuestbookModerateAction,
  type GuestbookSettings,
  type GuestbookStatusCounts,
  type GuestbookStatusFilter,
} from "../lib/types.ts";
import { guestbookApi } from "./api.ts";

export function formatGuestbookTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso.slice(0, 16);
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
}

export function useGuestbookAdmin() {
  const { t } = useAdminI18n();

  const items = ref<GuestbookAdminMessageDTO[]>([]);
  const total = ref(0);
  const page = ref(1);
  const pageSize = ADMIN_PAGE_SIZE;
  const statusFilter = ref<GuestbookStatusFilter>("all");
  const counts = ref<GuestbookStatusCounts>({ all: 0, approved: 0, pending: 0 });
  const loading = ref(false);
  const hasLoaded = ref(false);
  const busyIds = ref<Set<number>>(new Set());

  const replyDialogOpen = ref(false);
  const replyingMessage = ref<GuestbookAdminMessageDTO | null>(null);
  const savingReply = ref(false);

  const settingsDialogOpen = ref(false);
  const settings = ref<GuestbookSettings>({ ...DEFAULT_GUESTBOOK_SETTINGS });
  const loadingSettings = ref(false);
  const savingSettings = ref(false);

  async function loadMessages(targetPage = page.value): Promise<void> {
    loading.value = true;
    try {
      const res = await guestbookApi.listMessages({
        page: targetPage,
        pageSize,
        status: statusFilter.value,
      });
      items.value = res.items;
      total.value = res.total;
      page.value = res.page;
      counts.value = res.counts;
      hasLoaded.value = true;
    } catch (err) {
      toastApiError(err, t("guestbook.loading"));
    } finally {
      loading.value = false;
    }
  }

  function changeStatusFilter(next: GuestbookStatusFilter): void {
    statusFilter.value = next;
    void loadMessages(1);
  }

  function goToPage(nextPage: number): void {
    void loadMessages(nextPage);
  }

  async function applyAction(
    item: GuestbookAdminMessageDTO,
    action: Exclude<GuestbookModerateAction, "reply">,
  ): Promise<void> {
    if (busyIds.value.has(item.id)) return;
    const nextBusy = new Set(busyIds.value);
    nextBusy.add(item.id);
    busyIds.value = nextBusy;
    try {
      await guestbookApi.moderateMessage(item.id, action);
      toast.success(t("guestbook.actionDone"));
      await loadMessages(page.value);
    } catch (err) {
      toastApiError(err, t("guestbook.loading"));
    } finally {
      const cleaned = new Set(busyIds.value);
      cleaned.delete(item.id);
      busyIds.value = cleaned;
    }
  }

  function openReply(item: GuestbookAdminMessageDTO): void {
    replyingMessage.value = item;
    replyDialogOpen.value = true;
  }

  async function saveReply(replyText: string): Promise<void> {
    const target = replyingMessage.value;
    if (!target || savingReply.value) return;
    savingReply.value = true;
    try {
      await guestbookApi.moderateMessage(target.id, "reply", replyText);
      toast.success(t("guestbook.replySaved"));
      replyDialogOpen.value = false;
      await loadMessages(page.value);
    } catch (err) {
      toastApiError(err, t("guestbook.loading"));
    } finally {
      savingReply.value = false;
    }
  }

  async function removeMessage(item: GuestbookAdminMessageDTO): Promise<void> {
    const ok = await confirmDialog({
      title: t("guestbook.confirmDeleteTitle"),
      description: t("guestbook.confirmDeleteDesc", { author: item.authorName }),
      tone: "danger",
      confirmLabel: t("guestbook.delete"),
      cancelLabel: t("guestbook.cancel"),
    });
    if (!ok) return;
    try {
      await guestbookApi.deleteMessage(item.id);
      toast.success(t("guestbook.deleted"));
      await loadMessages(page.value);
    } catch (err) {
      toastApiError(err, t("guestbook.loading"));
    }
  }

  async function openSettings(): Promise<void> {
    settingsDialogOpen.value = true;
    loadingSettings.value = true;
    try {
      const res = await guestbookApi.getSettings();
      settings.value = { ...res.settings };
    } catch (err) {
      toastApiError(err, t("guestbook.settings"));
    } finally {
      loadingSettings.value = false;
    }
  }

  async function saveSettings(next: GuestbookSettings): Promise<void> {
    if (savingSettings.value) return;
    savingSettings.value = true;
    try {
      const res = await guestbookApi.updateSettings(next);
      settings.value = { ...res.settings };
      toast.success(t("guestbook.settingsSaved"));
      settingsDialogOpen.value = false;
    } catch (err) {
      toastApiError(err, t("guestbook.settings"));
    } finally {
      savingSettings.value = false;
    }
  }

  onMounted(() => {
    void loadMessages(1);
  });

  return {
    t,
    items,
    total,
    page,
    pageSize,
    statusFilter,
    counts,
    loading,
    hasLoaded,
    busyIds,
    replyDialogOpen,
    replyingMessage,
    savingReply,
    settingsDialogOpen,
    settings,
    loadingSettings,
    savingSettings,
    loadMessages,
    changeStatusFilter,
    goToPage,
    applyAction,
    openReply,
    saveReply,
    removeMessage,
    openSettings,
    saveSettings,
  };
}
