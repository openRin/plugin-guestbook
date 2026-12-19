<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import { RinButton, RinColumn, RinDialog, RinRow, RinTextarea } from "@openrin/ui";
import { ref, watch } from "vue";
import type { GuestbookAdminMessageDTO } from "../lib/types.ts";

const props = defineProps<{
  open: boolean;
  message: GuestbookAdminMessageDTO;
  saving: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [reply: string];
}>();

const { t } = useAdminI18n();
const draft = ref(props.message.ownerReply ?? "");

watch(
  () => props.message,
  (next) => {
    draft.value = next.ownerReply ?? "";
  },
);

function handleSubmit(): void {
  emit("submit", draft.value.trim());
}
</script>

<template>
  <RinDialog
    :open="props.open"
    :title="t('guestbook.replyDialogTitle', { author: props.message.authorName })"
    size="md"
    @update:open="emit('update:open', $event)"
  >
    <form class="gb-reply-form" @submit.prevent="handleSubmit">
      <RinColumn :gap="3">
        <p class="gb-reply-quote">{{ props.message.content }}</p>

        <RinTextarea
          v-model="draft"
          :rows="4"
          :maxlength="500"
          :placeholder="t('guestbook.replyPlaceholder')"
        />

        <RinRow :gap="2" justify="end">
          <RinButton
            type="button"
            variant="secondary"
            size="sm"
            @click="emit('update:open', false)"
          >
            {{ t("guestbook.cancel") }}
          </RinButton>
          <RinButton
            type="submit"
            variant="primary"
            size="sm"
            :disabled="props.saving"
          >
            {{ props.saving ? t("guestbook.saving") : t("guestbook.saveReply") }}
          </RinButton>
        </RinRow>
      </RinColumn>
    </form>
  </RinDialog>
</template>

<style scoped lang="less">
.gb-reply-quote {
  margin: 0;
  padding: 0.65rem 0.85rem;
  border: 1px solid var(--rin-border);
  border-radius: var(--rin-radius-sm);
  background: var(--rin-surface-subtle);
  color: var(--rin-text-muted);
  font-size: 0.8125rem;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
