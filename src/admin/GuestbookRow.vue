<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import { RinBadge, RinButton, RinColumn, RinRow } from "@openrin/ui";
import {
  Check,
  ExternalLink,
  MessageSquareReply,
  Pin,
  PinOff,
  Trash2,
  Undo2,
} from "lucide-vue-next";
import {
  type GuestbookAdminMessageDTO,
  type GuestbookModerateAction,
  getMoodEmoji,
} from "../lib/types.ts";
import { formatGuestbookTimestamp } from "./use-guestbook.ts";

defineProps<{
  item: GuestbookAdminMessageDTO;
  busy: boolean;
}>();

const emit = defineEmits<{
  action: [item: GuestbookAdminMessageDTO, action: Exclude<GuestbookModerateAction, "reply">];
  reply: [item: GuestbookAdminMessageDTO];
  delete: [item: GuestbookAdminMessageDTO];
}>();

const { t } = useAdminI18n();
</script>

<template>
  <div class="gb-admin-row">
    <RinColumn :gap="1" class="gb-admin-main">
      <RinRow :gap="2" align="center" wrap class="gb-admin-head">
        <span class="gb-admin-mood" aria-hidden="true">{{ getMoodEmoji(item.mood) }}</span>
        <span class="gb-admin-author">{{ item.authorName }}</span>
        <a
          v-if="item.authorUrl"
          :href="item.authorUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="gb-admin-link"
          :title="item.authorUrl"
        >
          <ExternalLink :size="12" />
        </a>
        <RinBadge v-if="item.status === 'pending'" tone="warning">
          {{ t("guestbook.statusPending") }}
        </RinBadge>
        <RinBadge v-if="item.isPinned" tone="accent">
          {{ t("guestbook.badgePinned") }}
        </RinBadge>
        <span class="gb-admin-time">{{ formatGuestbookTimestamp(item.createdAt) }}</span>
      </RinRow>

      <p class="gb-admin-content">{{ item.content }}</p>

      <div v-if="item.ownerReply" class="gb-admin-reply">
        <span class="gb-admin-reply-label">{{ t("guestbook.ownerReplyLabel") }}</span>
        <span class="gb-admin-reply-text">{{ item.ownerReply }}</span>
      </div>
    </RinColumn>

    <RinRow :gap="1" align="center" class="gb-admin-actions">
      <RinButton
        v-if="item.status === 'pending'"
        type="button"
        variant="ghost"
        size="sm"
        :disabled="busy"
        :title="t('guestbook.approve')"
        :aria-label="t('guestbook.approve')"
        @click="emit('action', item, 'approve')"
      >
        <Check :size="14" />
      </RinButton>
      <RinButton
        v-else
        type="button"
        variant="ghost"
        size="sm"
        :disabled="busy"
        :title="t('guestbook.reject')"
        :aria-label="t('guestbook.reject')"
        @click="emit('action', item, 'reject')"
      >
        <Undo2 :size="14" />
      </RinButton>
      <RinButton
        type="button"
        variant="ghost"
        size="sm"
        :disabled="busy"
        :title="item.isPinned ? t('guestbook.unpin') : t('guestbook.pin')"
        :aria-label="item.isPinned ? t('guestbook.unpin') : t('guestbook.pin')"
        @click="emit('action', item, item.isPinned ? 'unpin' : 'pin')"
      >
        <PinOff v-if="item.isPinned" :size="14" />
        <Pin v-else :size="14" />
      </RinButton>
      <RinButton
        type="button"
        variant="ghost"
        size="sm"
        :title="item.ownerReply ? t('guestbook.editReply') : t('guestbook.reply')"
        :aria-label="item.ownerReply ? t('guestbook.editReply') : t('guestbook.reply')"
        @click="emit('reply', item)"
      >
        <MessageSquareReply :size="14" />
      </RinButton>
      <RinButton
        type="button"
        variant="ghost"
        size="sm"
        :title="t('guestbook.delete')"
        :aria-label="t('guestbook.delete')"
        @click="emit('delete', item)"
      >
        <Trash2 :size="14" />
      </RinButton>
    </RinRow>
  </div>
</template>

<style scoped lang="less">
.gb-admin-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--rin-space-4);
  padding: 0.95rem 1.15rem;
  transition: background-color var(--rin-motion-fast);

  &:hover {
    background: var(--rin-surface-muted);
  }
}

.gb-admin-main {
  flex: 1 1 0%;
  min-width: 0;
}

.gb-admin-head {
  min-width: 0;
}

.gb-admin-mood {
  font-size: 1rem;
  line-height: 1;
}

.gb-admin-author {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--rin-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}

.gb-admin-link {
  display: inline-flex;
  align-items: center;
  color: var(--rin-text-muted);

  &:hover {
    color: var(--rin-accent);
  }

  &:focus-visible {
    outline: 2px solid var(--rin-accent);
    outline-offset: 2px;
    border-radius: 0.25rem;
  }
}

.gb-admin-time {
  font-size: 0.75rem;
  color: var(--rin-text-muted);
  font-variant-numeric: tabular-nums;
}

.gb-admin-content {
  margin: 0.15rem 0 0;
  font-size: 0.875rem;
  line-height: 1.55;
  color: var(--rin-text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.gb-admin-reply {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 0.5rem;
  margin-top: 0.35rem;
  padding-top: 0.45rem;
  border-top: 1px dashed var(--rin-border);
  font-size: 0.8125rem;
  line-height: 1.45;
}

.gb-admin-reply-label {
  font-weight: 600;
  color: var(--rin-accent);
  flex-shrink: 0;
}

.gb-admin-reply-text {
  color: var(--rin-text-muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.gb-admin-actions {
  flex-shrink: 0;
}

@media (max-width: 640px) {
  .gb-admin-row {
    flex-direction: column;
    gap: 0.65rem;
    padding: 0.85rem 1rem;
  }

  .gb-admin-main {
    flex: 0 0 auto;
    width: 100%;
  }

  .gb-admin-actions {
    width: 100%;
    justify-content: flex-end;
  }
}

@media (prefers-reduced-motion: reduce) {
  .gb-admin-row {
    transition: none;
  }
}
</style>
