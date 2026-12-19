<script setup lang="ts">
import { useAdminI18n } from "@openrin/admin-runtime";
import {
  RinButton,
  RinCheckbox,
  RinColumn,
  RinDialog,
  RinInput,
  RinRow,
} from "@openrin/ui";
import { ref, watch } from "vue";
import { MAX_COOLDOWN_SECONDS, type GuestbookSettings } from "../lib/types.ts";

const props = defineProps<{
  open: boolean;
  settings: GuestbookSettings;
  loading: boolean;
  saving: boolean;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  submit: [settings: GuestbookSettings];
}>();

const { t } = useAdminI18n();
const preModeration = ref(props.settings.preModeration);
const danmakuEnabled = ref(props.settings.danmakuEnabled);
const cooldownStr = ref(String(props.settings.cooldownSeconds));

watch(
  () => props.settings,
  (next) => {
    preModeration.value = next.preModeration;
    danmakuEnabled.value = next.danmakuEnabled;
    cooldownStr.value = String(next.cooldownSeconds);
  },
  { deep: true },
);

function handleSubmit(): void {
  const parsed = Number(cooldownStr.value);
  const cooldownSeconds =
    Number.isFinite(parsed) && parsed >= 0
      ? Math.min(MAX_COOLDOWN_SECONDS, Math.floor(parsed))
      : 0;
  emit("submit", {
    preModeration: preModeration.value,
    danmakuEnabled: danmakuEnabled.value,
    cooldownSeconds,
  });
}
</script>

<template>
  <RinDialog
    :open="props.open"
    :title="t('guestbook.settingsDialogTitle')"
    size="md"
    @update:open="emit('update:open', $event)"
  >
    <form @submit.prevent="handleSubmit">
      <RinColumn :gap="4">
        <RinColumn :gap="1">
          <RinCheckbox
            v-model="preModeration"
            :label="t('guestbook.settingPreModeration')"
            :disabled="props.loading"
          />
          <span class="gb-setting-desc">{{ t("guestbook.settingPreModerationDesc") }}</span>
        </RinColumn>

        <RinColumn :gap="1">
          <RinCheckbox
            v-model="danmakuEnabled"
            :label="t('guestbook.settingDanmaku')"
            :disabled="props.loading"
          />
          <span class="gb-setting-desc">{{ t("guestbook.settingDanmakuDesc") }}</span>
        </RinColumn>

        <RinColumn :gap="1">
          <label class="gb-setting-label" for="gb-cooldown-input">
            {{ t("guestbook.settingCooldown") }}
          </label>
          <RinInput
            id="gb-cooldown-input"
            v-model="cooldownStr"
            type="number"
            :min="0"
            :max="MAX_COOLDOWN_SECONDS"
            :disabled="props.loading"
          />
          <span class="gb-setting-desc">{{ t("guestbook.settingCooldownDesc") }}</span>
        </RinColumn>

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
            :disabled="props.loading || props.saving"
          >
            {{ props.saving ? t("guestbook.saving") : t("guestbook.saveSettings") }}
          </RinButton>
        </RinRow>
      </RinColumn>
    </form>
  </RinDialog>
</template>

<style scoped lang="less">
.gb-setting-label {
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--rin-text);
}

.gb-setting-desc {
  font-size: 0.75rem;
  line-height: 1.45;
  color: var(--rin-text-muted);
}
</style>
