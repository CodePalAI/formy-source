<template>
  <Transition name="bulkbar">
    <div
      v-if="count > 0"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pe-4 sm:ps-68"
      data-testid="dashboard-bulk-bar"
      data-bottom-action-bar
    >
      <div
        class="pointer-events-auto flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-2xl border border-brand-200 bg-white px-3 py-3 shadow-lg"
        role="group"
        :aria-label="$t('dashboard.bulk.selected', { count })"
        :aria-busy="!!busy"
      >
        <div class="flex items-center gap-2 ps-1">
          <span class="flex h-7 min-w-7 items-center justify-center rounded-full bg-brand-500 px-2 text-xs font-bold text-white tabular-nums">
            {{ count }}
          </span>
          <span class="text-sm font-medium text-ink-700">{{ $t('dashboard.bulk.selected', { count }) }}</span>
        </div>

        <div class="flex flex-1 flex-wrap items-center justify-end gap-1.5">
          <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-globe-alt" :aria-label="$t('dashboard.bulk.publish')" :loading="busy === 'publish'" :disabled="!!busy" @click="run('publish')">
            <span class="hidden sm:inline">{{ $t('dashboard.bulk.publish') }}</span>
          </UButton>
          <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-pencil" :aria-label="$t('dashboard.bulk.draft')" :loading="busy === 'draft'" :disabled="!!busy" @click="run('draft')">
            <span class="hidden sm:inline">{{ $t('dashboard.bulk.draft') }}</span>
          </UButton>
          <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-star" :aria-label="$t('dashboard.bulk.pin')" :loading="busy === 'pin'" :disabled="!!busy" @click="run('pin')">
            <span class="hidden sm:inline">{{ $t('dashboard.bulk.pin') }}</span>
          </UButton>
          <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-folder-arrow-down" :aria-label="$t('dashboard.bulk.move')" :loading="busy === 'move'" :disabled="!!busy" @click="moveOpen = true">
            <span class="hidden sm:inline">{{ $t('dashboard.bulk.move') }}</span>
          </UButton>
          <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-magnifying-glass" :aria-label="$t('dashboard.bulk.replace')" :disabled="!!busy" data-testid="dashboard-bulk-replace" @click="replaceOpen = true">
            <span class="hidden sm:inline">{{ $t('dashboard.bulk.replace') }}</span>
          </UButton>
          <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-megaphone" :aria-label="$t('dashboard.bulk.add_notice')" :disabled="!!busy" data-testid="dashboard-bulk-add-notice" @click="noticeOpen = true">
            <span class="hidden sm:inline">{{ $t('dashboard.bulk.add_notice') }}</span>
          </UButton>
          <UButton color="neutral" variant="ghost" size="sm" icon="i-heroicons-document-arrow-down" :aria-label="$t('dashboard.bulk.export_pdf')" :disabled="!!busy" data-testid="dashboard-bulk-export-pdf" @click="exportPdfOpen = true">
            <span class="hidden sm:inline">{{ $t('dashboard.bulk.export_pdf') }}</span>
          </UButton>
          <UButton color="error" variant="ghost" size="sm" icon="i-heroicons-trash" :aria-label="$t('dashboard.bulk.trash')" :loading="busy === 'trash'" :disabled="!!busy" @click="confirmTrash">
            <span class="hidden sm:inline">{{ $t('dashboard.bulk.trash') }}</span>
          </UButton>

          <span class="h-5 w-px bg-ink-200" aria-hidden="true" />

          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-heroicons-x-mark"
            :aria-label="$t('dashboard.bulk.clear')"
            :disabled="!!busy"
            @click="$emit('clear')"
          />
        </div>
      </div>

      <MoveToFolderModal
        v-model="moveOpen"
        :folders="folders"
        @select="onMove"
      />

      <!--
        Mounted only while open. These dialogs set up polling and query-cache
        wiring in `setup`, and doing that on every dashboard render — for
        dialogs most sessions never open — is work nobody asked for.
      -->
      <BulkReplaceTextModal
        v-if="replaceOpen"
        v-model="replaceOpen"
        :ids="ids"
        :workspace-id="workspaceId"
        @done="$emit('done', [], ids)"
      />

      <BulkAddNoticeModal
        v-if="noticeOpen"
        v-model="noticeOpen"
        :ids="ids"
        :workspace-id="workspaceId"
        @done="$emit('done', [], ids)"
      />

      <BulkPdfExportModal
        v-if="exportPdfOpen"
        v-model="exportPdfOpen"
        :ids="ids"
        :workspace-id="workspaceId"
      />
    </div>
  </Transition>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import MoveToFolderModal from '~/components/pages/home/MoveToFolderModal.vue'
import BulkReplaceTextModal from '~/components/pages/home/BulkReplaceTextModal.vue'
import BulkAddNoticeModal from '~/components/pages/home/BulkAddNoticeModal.vue'
import BulkPdfExportModal from '~/components/pages/home/BulkPdfExportModal.vue'
import { useBulkFormActions } from '~/composables/query/forms/useBulkFormActions'
import { useSignedAllowanceToasts } from '~/composables/useSignedAllowance'
import { handlePlanLimitWarning } from '~/composables/usePlanLimitUpgrade'
import { handleEmailVerificationWarning } from '~/composables/useEmailVerificationRequired'

const props = defineProps({
  ids: { type: Array, default: () => [] },
  expectedRevisions: { type: Object, default: () => ({}) },
  folders: { type: Array, default: () => [] },
  workspaceId: { type: [Number, String, null], default: null },
  /** The workspace record, for who may act on a signed-document summary. */
  workspace: { type: Object, default: null },
})

const emit = defineEmits(['clear', 'done'])

const { t } = useI18n()
const { success: successToast, warning: warningToast, error: errorToast } = useAlert()
const { run: bulkRun } = useBulkFormActions()
const mutation = bulkRun()
const { announce: announceSignedAllowance } = useSignedAllowanceToasts()

const count = computed(() => props.ids.length)
const busy = ref(null)
const moveOpen = ref(false)
const replaceOpen = ref(false)
const noticeOpen = ref(false)
const exportPdfOpen = ref(false)
let selectionGeneration = 0
let disposed = false

watch([
  () => props.workspaceId,
  () => JSON.stringify(props.ids.map(String).sort()),
], () => {
  selectionGeneration++
  moveOpen.value = false
}, { flush: 'sync' })
onBeforeUnmount(() => { disposed = true })

function captureSelection() {
  return {
    workspaceId: props.workspaceId, ids: [...props.ids], generation: selectionGeneration,
    expectedRevisions: Object.fromEntries(props.ids.map(id => [id, props.expectedRevisions[id]])),
  }
}

function isCurrentSelection(selection) {
  return !disposed && selection.generation === selectionGeneration &&
    selection.workspaceId === props.workspaceId &&
    selection.ids.length > 0 && selection.ids.length === props.ids.length &&
    selection.ids.every((id) => props.ids.includes(id))
}

function execute(action, extra = {}, target = captureSelection()) {
  if (busy.value) return
  if (!isCurrentSelection(target)) {
    warningToast(t('dashboard.bulk.selection_changed'))
    return
  }
  busy.value = action
  mutation.mutate(
    { workspaceId: target.workspaceId, action, ids: target.ids, expectedRevisions: target.expectedRevisions, ...extra },
    {
      onSuccess: (data) => {
        const failed = Array.isArray(data?.failed) ? data.failed.length : 0
        if (failed > 0) {
          warningToast(t('dashboard.bulk.partial', { updated: data.updated, failed }))
          // Forms a publish gate kept as drafts: the reason and the next step
          // (verify the address, or the plan limit and the way past it).
          if (action === 'publish') {
            handleEmailVerificationWarning(data)
            handlePlanLimitWarning(data)
          }
        } else {
          successToast(t('dashboard.bulk.done', { count: data?.updated ?? target.ids.length }))
        }
        // Published forms that collect signatures: one summary of what the
        // account's signed documents allow, and the next step when low.
        if (action === 'publish' && data?.signed_allowance) {
          announceSignedAllowance({
            payload: data.signed_allowance,
            workspace: String(props.workspace?.id) === String(target.workspaceId) ? props.workspace : null,
            publishedCount: data.updated ?? target.ids.length,
            signatureCount: Array.isArray(data.signature_form_ids) ? data.signature_form_ids.length : 1,
            surface: 'bulk_publish',
          })
        }
        if (isCurrentSelection(target)) {
          emit('done', Array.isArray(data?.failed) ? data.failed : [], target.ids)
        }
      },
      onError: () => errorToast(t('dashboard.bulk.error')),
      onSettled: () => {
        busy.value = null
      },
    }
  )
}

function run(action) {
  execute(action)
}

function onMove(folderId) {
  execute('move', { folderId })
}

function confirmTrash() {
  const target = captureSelection()
  useAlert().confirm(
    t('dashboard.bulk.trash_confirm', { count: target.ids.length }),
    () => execute('trash', {}, target),
    () => {},
    10000,
    {
      successLabel: t('dashboard.bulk.trash'),
      failureLabel: t('dashboard.bulk.clear'),
      title: t('dashboard.bulk.trash_title'),
    }
  )
}
</script>

<style scoped>
.bulkbar-enter-active,
.bulkbar-leave-active {
  transition: transform 0.18s ease, opacity 0.18s ease;
}
.bulkbar-enter-from,
.bulkbar-leave-to {
  transform: translateY(0.75rem);
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .bulkbar-enter-active,
  .bulkbar-leave-active {
    transition: none;
  }
}
</style>
