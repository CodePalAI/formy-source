<template>
  <div>
    <UDropdownMenu :items="items">
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-heroicons-wrench-screwdriver"
        trailing-icon="i-heroicons-chevron-down"
        :label="$t('dashboard.workspace_actions.trigger')"
        data-testid="dashboard-workspace-actions"
      />
    </UDropdownMenu>

    <!--
      Opened with no selection, so each dialog defaults its own scope to the
      whole workspace — which is the only scope this entry point offers.
    -->
    <BulkReplaceTextModal
      v-if="replaceOpen"
      v-model="replaceOpen"
      :ids="[]"
      :workspace-id="workspaceId"
    />

    <BulkAddNoticeModal
      v-if="noticeOpen"
      v-model="noticeOpen"
      :ids="[]"
      :workspace-id="workspaceId"
    />

    <BulkPdfExportModal
      v-if="exportPdfOpen"
      v-model="exportPdfOpen"
      :ids="[]"
      :workspace-id="workspaceId"
    />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import BulkReplaceTextModal from '~/components/pages/home/BulkReplaceTextModal.vue'
import BulkAddNoticeModal from '~/components/pages/home/BulkAddNoticeModal.vue'
import BulkPdfExportModal from '~/components/pages/home/BulkPdfExportModal.vue'

/**
 * Formy — bulk actions that are not about the current selection.
 *
 * The selection bar already offers these, but only once forms are ticked, and
 * the operation this product was built for — change one sentence across an
 * entire archive — has nothing to do with which forms happen to be selected.
 * Reaching it by ticking a form you do not care about, in order to open a
 * dialog whose scope you then switch to "all forms", reads as a bug.
 *
 * So the same dialogs get a second, selection-free door, and "select visible"
 * stays what it says it is rather than becoming the way in to everything.
 */

defineProps({
  workspaceId: { type: [Number, String, null], default: null },
})

const { t } = useI18n()

const replaceOpen = ref(false)
const noticeOpen = ref(false)
const exportPdfOpen = ref(false)

const items = computed(() => [[
  {
    label: t('dashboard.bulk.replace'),
    icon: 'i-heroicons-magnifying-glass',
    onSelect: () => { replaceOpen.value = true },
  },
  {
    label: t('dashboard.bulk.add_notice'),
    icon: 'i-heroicons-megaphone',
    onSelect: () => { noticeOpen.value = true },
  },
  {
    label: t('dashboard.bulk.export_pdf'),
    icon: 'i-heroicons-arrow-down-tray',
    onSelect: () => { exportPdfOpen.value = true },
  },
]])
</script>
