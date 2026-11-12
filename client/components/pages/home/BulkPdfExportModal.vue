<template>
  <UModal
    v-model:open="isOpen"
    :title="$t('dashboard.export_pdf.title')"
    :description="$t('dashboard.export_pdf.subtitle')"
    :ui="{ content: 'sm:max-w-lg', title: 'text-lg font-semibold text-ink-900', description: 'text-sm text-ink-600' }"
    :content="{ dir: direction }"
  >
    <template #body>
      <div class="flex flex-col gap-4" data-testid="bulk-pdf-body">
        <URadioGroup
          v-model="scope"
          :items="scopeItems"
          :disabled="busy"
          :aria-label="$t('dashboard.export_pdf.scope_label')"
          data-testid="bulk-pdf-scope"
        />

        <div v-if="busy" class="flex flex-col gap-1.5" data-testid="bulk-pdf-progress">
          <UProgress :model-value="progress" />
          <p class="text-xs text-ink-500 tabular-nums">
            {{ $t('dashboard.export_pdf.progress', { processed: job?.processed ?? 0, total: job?.total ?? 0 }) }}
          </p>
        </div>

        <div
          v-if="state === 'completed'"
          class="rounded-xl border border-emerald-200 bg-emerald-50 p-3"
          data-testid="bulk-pdf-result"
        >
          <p class="text-sm font-medium text-emerald-900">
            {{ $t('dashboard.export_pdf.ready') }}
            <span class="font-normal">
              · {{ $t('dashboard.export_pdf.ready_summary', { count: job?.written ?? 0 }, job?.written ?? 0) }}
            </span>
          </p>
          <p v-if="failedCount" class="mt-1 text-xs text-amber-700">
            {{ $t('dashboard.export_pdf.failed_forms', { count: failedCount }, failedCount) }}
          </p>
          <p class="mt-1 text-xs text-emerald-800">
            {{ $t('dashboard.export_pdf.expires') }}
          </p>
        </div>

        <p v-if="state === 'failed'" class="text-sm text-red-600" data-testid="bulk-pdf-error">
          {{ error || $t('dashboard.export_pdf.error') }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full items-center justify-end gap-2">
        <UButton color="neutral" variant="ghost" :disabled="busy" @click="isOpen = false">
          {{ $t('dashboard.export_pdf.close') }}
        </UButton>

        <UButton
          v-if="state === 'completed' && job?.file_url"
          color="primary"
          icon="i-heroicons-arrow-down-tray"
          :to="job.file_url"
          target="_blank"
          rel="noopener noreferrer"
          external
          data-testid="bulk-pdf-download"
        >
          {{ $t('dashboard.export_pdf.download') }}
        </UButton>

        <UButton
          v-else
          color="primary"
          :loading="busy"
          :disabled="busy || !workspaceId || (scope === 'selected' && ids.length === 0)"
          data-testid="bulk-pdf-start"
          @click="start"
        >
          {{ busy ? $t('dashboard.export_pdf.preparing') : $t('dashboard.export_pdf.start') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { useAppDirection } from '~/composables/useAppDirection'
import { useBulkPdfExport } from '~/composables/query/forms/useBulkFormJobs'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  ids: { type: Array, default: () => [] },
  workspaceId: { type: [Number, String, null], default: null },
})

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()
const { direction } = useAppDirection()
const { state, job, error, busy, progress, run, reset } = useBulkPdfExport()

const scope = ref(props.ids.length > 0 ? 'selected' : 'workspace')

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
})

const failedCount = computed(() => (Array.isArray(job.value?.failed) ? job.value.failed.length : 0))

const scopeItems = computed(() => [
  { value: 'selected', label: t('dashboard.export_pdf.scope_selected', { count: props.ids.length }) },
  { value: 'workspace', label: t('dashboard.export_pdf.scope_workspace') },
])

// Mounted only while open, so the initial values above *are* the open state
// and there is no second opening to reset for. Closing stops the poll.
onBeforeUnmount(reset)

function start() {
  if (!props.workspaceId) return

  run(props.workspaceId, {
    scope: scope.value,
    ids: scope.value === 'selected' ? props.ids : undefined,
  })
}
</script>
