<template>
  <UModal
    v-model:open="open"
    :title="$t('dashboard.import.title')"
    :description="$t('dashboard.import.subtitle')"
    :dismissible="!busy"
    :close="!busy"
    :ui="{ content: 'sm:max-w-2xl', title: 'text-lg font-semibold text-ink-900', description: 'text-sm text-ink-600' }"
    :content="{ dir: direction }"
  >
    <UButton
      color="neutral"
      variant="outline"
      icon="i-heroicons-document-arrow-up"
      size="lg"
      class="justify-center rounded-xl"
      :label="$t('dashboard.import.trigger')"
      data-testid="dashboard-import-documents"
    />

    <template #body>
      <div class="flex flex-col gap-4" data-testid="bulk-import-body">
        <label
          v-if="state === 'idle'"
          class="flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-5 py-7 text-center transition-[border-color,background-color] focus-within:ring-2 focus-within:ring-brand-400 focus-within:ring-offset-2"
          :class="dragging ? 'border-brand-500 bg-brand-50' : 'border-ink-300 bg-ink-50 hover:border-brand-400 hover:bg-brand-50/40'"
          @dragenter.prevent="dragging = true"
          @dragover.prevent="dragging = true"
          @dragleave.prevent="dragging = false"
          @drop.prevent="onDrop"
        >
          <input
            ref="input"
            type="file"
            multiple
            :accept="accept"
            class="sr-only"
            data-testid="bulk-import-input"
            @change="onChange"
          >
          <UIcon name="i-heroicons-arrow-up-tray" class="h-7 w-7 text-ink-500" aria-hidden="true" />
          <span class="mt-2.5 text-sm font-medium text-ink-800">{{ $t('dashboard.import.drop_title') }}</span>
          <span class="mt-1 max-w-sm text-xs leading-5 text-ink-500">{{ $t('dashboard.import.drop_hint') }}</span>
        </label>

        <DocumentConversionNote
          v-if="state === 'idle'"
          :limits="aiLimits?.document_conversion"
        />

        <div
          v-if="rejected.length"
          class="rounded-xl border border-amber-200 bg-amber-50 p-3"
          data-testid="bulk-import-rejected"
        >
          <p class="text-sm font-medium text-amber-900">
            {{ $t('dashboard.import.skipped', { count: rejected.length }, rejected.length) }}
          </p>
          <ul class="mt-1.5 flex max-h-32 flex-col gap-1 overflow-y-auto">
            <li v-for="item in rejected" :key="item.name" class="truncate text-xs text-amber-800" dir="auto">
              {{ item.name }}
            </li>
          </ul>
        </div>

        <div v-if="documents.length" class="flex flex-col gap-2.5" data-testid="bulk-import-progress">
          <div class="flex items-baseline justify-between gap-2">
            <p class="text-sm font-medium text-ink-800">
              {{ state === 'completed'
                ? $t('dashboard.import.finished')
                : $t('dashboard.import.working') }}
            </p>
            <p class="shrink-0 text-xs text-ink-500 tabular-nums">
              {{ $t('dashboard.import.counted', { done, total }) }}
            </p>
          </div>

          <UProgress :model-value="progress" />

          <ul class="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
            <li
              v-for="doc in documents"
              :key="doc.key"
              class="flex items-center justify-between gap-3 rounded-lg bg-ink-50 px-2.5 py-2"
            >
              <span class="min-w-0 flex-1 truncate text-sm text-ink-800" dir="auto">{{ doc.name }}</span>

              <span
                v-if="doc.status === 'imported' && doc.report"
                class="shrink-0 text-xs text-amber-700"
                data-testid="bulk-import-partial"
              >
                {{ $t('dashboard.import.partial', { read: doc.report.pages_read, total: doc.report.pages_total }) }}
              </span>

              <NuxtLink
                v-if="doc.status === 'imported' && doc.form?.slug"
                :to="{ name: 'forms-slug-edit', params: { slug: doc.form.slug } }"
                class="shrink-0 text-xs font-medium text-brand-600 hover:underline"
              >
                {{ $t('dashboard.import.open_form') }}
              </NuxtLink>

              <span
                v-else-if="doc.status === 'failed' && doc.refusal?.code === 'fields_per_form'"
                class="shrink-0 text-xs text-amber-700"
                data-testid="bulk-import-over-limit"
              >
                {{ $t('dashboard.import.over_limit', { count: doc.refusal.current, limit: doc.refusal.limit }) }}
              </span>

              <span v-else class="shrink-0 text-xs" :class="statusClass(doc.status)">
                {{ $t(`dashboard.import.status_${doc.status}`) }}
              </span>
            </li>
          </ul>
        </div>

        <div
          v-if="state === 'completed'"
          class="rounded-xl border border-emerald-200 bg-emerald-50 p-3"
          data-testid="bulk-import-result"
        >
          <p class="text-sm font-medium text-emerald-900">
            {{ $t('dashboard.import.done', { count: imported.length }, imported.length) }}
          </p>
          <p v-if="failed.length" class="mt-1 text-xs text-amber-700">
            {{ $t('dashboard.import.done_failed', { count: failed.length }, failed.length) }}
          </p>
          <p class="mt-2 text-xs leading-relaxed text-emerald-800">
            {{ $t('dashboard.import.draft_hint') }}
          </p>
        </div>

        <p v-if="state === 'failed'" class="text-sm text-red-600" data-testid="bulk-import-error">
          {{ error || $t('dashboard.import.error') }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full items-center justify-end gap-2">
        <UButton color="neutral" variant="ghost" :disabled="busy" @click="open = false">
          {{ $t('dashboard.import.close') }}
        </UButton>
        <UButton
          v-if="state === 'completed'"
          color="neutral"
          variant="soft"
          data-testid="bulk-import-again"
          @click="startOver"
        >
          {{ $t('dashboard.import.again') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { ref, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { useAppDirection } from '~/composables/useAppDirection'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace'
import { AI_DOCUMENT_ACCEPT } from '~/composables/forms/useAiDocumentReader'
import { useBulkFormImport } from '~/composables/forms/useBulkFormImport'
import { useAiQuota } from '~/composables/forms/useAiQuota'
import DocumentConversionNote from './DocumentConversionNote.vue'

const { direction } = useAppDirection()
const queryClient = useQueryClient()
const { current: workspace } = useCurrentWorkspace()
const { error: errorToast } = useAlert()
const { t } = useI18n()
const { limits: aiLimits, refresh: refreshLimits } = useAiQuota({ workspaceId: () => workspace.value?.id })

const {
  documents, state, error, busy, total, done, progress, imported, failed, select, run, reset,
} = useBulkFormImport()

const open = ref(false)
const dragging = ref(false)
const rejected = ref([])
const input = ref(null)
const accept = AI_DOCUMENT_ACCEPT

function statusClass(status) {
  return {
    pending: 'text-ink-500',
    reading: 'text-brand-600',
    imported: 'text-emerald-600',
    failed: 'text-amber-700',
  }[status] ?? 'text-ink-500'
}

function startOver() {
  reset()
  rejected.value = []
}

// Closing while idle discards nothing; closing after a run should not leave the
// previous import's list waiting behind the button next time it opens.
watch(open, (value) => {
  if (!value) startOver()
  else refreshLimits()
})

// Imported forms are drafts in this workspace, so the dashboard list behind the
// dialog is out of date the moment the first one lands.
watch(state, (value) => {
  if (value !== 'completed') return
  if (workspace.value?.id) {
    queryClient.invalidateQueries({ queryKey: ['forms', 'list', workspace.value.id] })
  }
})

function begin(files) {
  const { accepted, rejected: skipped } = select(files, aiLimits.value?.attachment_max_bytes)

  rejected.value = skipped

  if (accepted.length === 0) {
    if (skipped.length > 0) errorToast(t('dashboard.import.none_usable'))
    return
  }

  if (!workspace.value?.id) return

  run(workspace.value.id, accepted)
}

function onChange(event) {
  begin(event.target?.files)
  if (input.value) input.value.value = ''
}

function onDrop(event) {
  dragging.value = false
  begin(event.dataTransfer?.files)
}
</script>
