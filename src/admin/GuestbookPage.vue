<script setup lang="ts">
import { useTopbarPublicLink } from "@openrin/admin-runtime";
import { AdminListState, AdminPagination } from "@openrin/admin-ui";
import {
  RinButton,
  RinColumn,
  RinRow,
  RinSegmented,
  type RinSegmentedOption,
} from "@openrin/ui";
import { RefreshCw, Settings2 } from "lucide-vue-next";
import { computed, defineAsyncComponent } from "vue";
import type { GuestbookStatusFilter } from "../lib/types.ts";
import GuestbookRow from "./GuestbookRow.vue";
import { useGuestbookAdmin } from "./use-guestbook.ts";

const ReplyDialog = defineAsyncComponent(() => import("./ReplyDialog.vue"));
const SettingsDialog = defineAsyncComponent(() => import("./SettingsDialog.vue"));

const {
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
} = useGuestbookAdmin();

const filterOptions = computed<RinSegmentedOption[]>(() => [
  { value: "all", label: t("guestbook.filterAll"), count: counts.value.all },
  { value: "pending", label: t("guestbook.filterPending"), count: counts.value.pending },
  { value: "approved", label: t("guestbook.filterApproved"), count: counts.value.approved },
]);

useTopbarPublicLink(() => ({
  href: "/guestbook",
  label: t("guestbook.visitPage"),
  title: t("guestbook.visitPage"),
  icon: "external-link",
}));
</script>

<template>
  <RinColumn :gap="4">
    <RinRow :gap="3" align="center" justify="between" wrap class="gb-admin-toolbar">
      <RinSegmented
        :model-value="statusFilter"
        :options="filterOptions"
        size="sm"
        @update:model-value="changeStatusFilter($event as GuestbookStatusFilter)"
      />

      <RinRow :gap="2" align="center">
        <RinButton
          type="button"
          variant="secondary"
          size="sm"
          :disabled="loading"
          @click="loadMessages(page)"
        >
          <RefreshCw :size="14" />
          <span>{{ t("guestbook.refresh") }}</span>
        </RinButton>
        <RinButton
          type="button"
          variant="secondary"
          size="sm"
          @click="openSettings"
        >
          <Settings2 :size="14" />
          <span>{{ t("guestbook.settings") }}</span>
        </RinButton>
      </RinRow>
    </RinRow>

    <AdminListState
      layout="list-card"
      :loading="loading"
      :has-loaded="hasLoaded"
      :empty="items.length === 0"
      :empty-title="statusFilter === 'all' ? t('guestbook.emptyTitle') : t('guestbook.emptyFilterTitle')"
      :empty-description="statusFilter === 'all' ? t('guestbook.emptyDesc') : t('guestbook.emptyFilterDesc')"
    >
      <GuestbookRow
        v-for="item in items"
        :key="item.id"
        :item="item"
        :busy="busyIds.has(item.id)"
        @action="applyAction"
        @reply="openReply"
        @delete="removeMessage"
      />
    </AdminListState>

    <AdminPagination
      :page="page"
      :page-size="pageSize"
      :total="total"
      :loading="loading"
      @change="goToPage"
    />

    <ReplyDialog
      v-if="replyDialogOpen && replyingMessage"
      v-model:open="replyDialogOpen"
      :message="replyingMessage"
      :saving="savingReply"
      @submit="saveReply"
    />

    <SettingsDialog
      v-if="settingsDialogOpen"
      v-model:open="settingsDialogOpen"
      :settings="settings"
      :loading="loadingSettings"
      :saving="savingSettings"
      @submit="saveSettings"
    />
  </RinColumn>
</template>

<style scoped lang="less">
.gb-admin-toolbar {
  width: 100%;
}
</style>
