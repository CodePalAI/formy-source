<template>
  <UModal
    v-model:open="isOpen"
    :title="$t('dashboard.notice.title')"
    :description="$t('dashboard.notice.subtitle')"
    :ui="{ content: 'sm:max-w-2xl', title: 'text-lg font-semibold text-ink-900', description: 'text-sm text-ink-600' }"
    :content="{ dir: direction }"
  >
    <template #body>
      <div class="flex flex-col gap-4" data-testid="bulk-notice-body">
        <UFormField
          :label="$t('dashboard.notice.content_label')"
          :help="$t('dashboard.notice.content_hint')"
          name="content"
        >
          <UTextarea
            v-model="content"
            :placeholder="$t('dashboard.notice.content_placeholder')"
            :rows="3"
            :maxlength="MAX_LENGTH"
            :disabled="locked"
            :dir="fieldDir(content)"
            data-testid="bulk-notice-content"
            class="w-full"
          />
        </UFormField>

        <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
          <URadioGroup
            v-model="position"
            :items="positionItems"
            :disabled="locked"
            :aria-label="$t('dashboard.notice.position_label')"
            orientation="horizontal"
            data-testid="bulk-notice-position"
          />

          <URadioGroup
            v-model="scope"
            :items="scopeItems"
            :disabled="locked"
            :aria-label="$t('dashboard.notice.scope_label')"
            orientation="horizontal"
            data-testid="bulk-notice-scope"
          />
        </div>

        <div
          v-if="preview"
          class="rounded-xl border border-ink-200 bg-ink-50/60 p-3"
          data-testid="bulk-notice-preview"
        >
          <p v-if="preview.will_change === 0" class="text-sm text-ink-600">
            {{ $t('dashboard.notice.preview_empty') }}
          </p>

          <template v-else>
            <p class="text-sm font-medium text-ink-800">
              {{ $t('dashboard.notice.preview_summary', { count: preview.will_change }, preview.will_change) }}
            </p>
            <p v-if="preview.already_present" class="mt-1 text-xs text-ink-600">
              {{ $t('dashboard.notice.preview_already', { count: preview.already_present }, preview.already_present) }}
            </p>

            <ul class="mt-2.5 flex max-h-56 flex-col gap-1.5 overflow-y-auto">
              <li
                v-for="form in preview.sample"
                :key="form.id"
                class="flex items-baseline justify-between gap-2 rounded-lg bg-white p-2.5 shadow-xs"
              >
                <span class="truncate text-sm text-ink-800">{{ form.title }}</span>
                <span
                  class="shrink-0 text-xs"
                  :class="form.will_change ? 'text-ink-500' : 'text-emerald-600'"
                >
                  {{ form.will_change ? $t('dashboard.notice.row_will_change') : $t('dashboard.notice.row_already') }}
                </span>
              </li>
            </ul>

            <p v-if="preview.sample_truncated" class="mt-2 text-xs text-ink-500">
              {{ $t('dashboard.notice.preview_truncated', { count: preview.sample.length }) }}
            </p>
          </template>
        </div>

        <div
          v-if="state === 'running' || state === 'starting'"
          class="flex flex-col gap-1.5"
          data-testid="bulk-notice-progress"
        >
          <UProgress :model-value="progress" />
          <p class="text-xs text-ink-500 tabular-nums">
            {{ $t('dashboard.notice.progress', { processed: job?.processed ?? 0, total: job?.total ?? 0 }) }}
          </p>
        </div>

        <div
          v-if="state === 'completed'"
          class="rounded-xl border border-emerald-200 bg-emerald-50 p-3"
          data-testid="bulk-notice-result"
        >
          <p class="text-sm font-medium text-emerald-900">
            {{ $t('dashboard.notice.done', { count: job?.updated ?? 0 }, job?.updated ?? 0) }}
          </p>
          <p v-if="job?.skipped" class="mt-1 text-xs text-emerald-800">
            {{ $t('dashboard.notice.done_skipped', { count: job.skipped }, job.skipped) }}
          </p>
          <p v-if="failedCount" class="mt-1 text-xs text-amber-700">
            {{ $t('dashboard.notice.done_failed', { count: failedCount }, failedCount) }}
          </p>
          <template v-if="job?.updated">
            <p class="mt-2 text-xs leading-relaxed text-emerald-800">
              {{ $t('dashboard.notice.undo_hint') }}
            </p>
            <BulkUndoButton :workspace-id="workspaceId" :batch-id="job?.job_id" />
          </template>
        </div>

        <p v-if="previewError" class="text-sm text-red-600" data-testid="bulk-notice-preview-error">
          {{ previewError }}
        </p>

        <p v-if="state === 'failed'" class="text-sm text-red-600" data-testid="bulk-notice-error">
          {{ error || $t('dashboard.notice.error') }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full items-center justify-end gap-2">
        <UButton color="neutral" variant="ghost" :disabled="locked" @click="isOpen = false">
          {{ $t('dashboard.notice.close') }}
        </UButton>
        <UButton
          color="neutral"
          variant="soft"
          :loading="previewing"
          :disabled="!trimmedContent || locked"
          data-testid="bulk-notice-preview-button"
          @click="runPreview"
        >
          {{ previewing ? $t('dashboard.notice.previewing') : $t('dashboard.notice.preview') }}
        </UButton>
        <UButton
          color="primary"
          :loading="locked"
          :disabled="!canApply"
          data-testid="bulk-notice-apply"
          @click="apply"
        >
          {{ locked ? $t('dashboard.notice.applying') : $t('dashboard.notice.apply') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { useAppDirection } from '~/composables/useAppDirection'
import { fieldDir } from '~/lib/bidi.js'
import { useBulkNotice } from '~/composables/query/forms/useBulkFormJobs'
import BulkUndoButton from '~/components/pages/home/BulkUndoButton.vue'
import { noticeContentToHtml } from '~/lib/forms/notice-content'
import { readableServerMessage } from '~/lib/server-message'

// Matches FormNoticeAppender::MAX_CONTENT_LENGTH, minus room for the paragraph
// markup this component adds around what the user typed.
const MAX_LENGTH = 1800

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  ids: { type: Array, default: () => [] },
  workspaceId: { type: [Number, String, null], default: null },
})

const emit = defineEmits(['update:modelValue', 'done'])

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const queryClient = useQueryClient()
const { state, job, error, progress, run, reset, preview: previewRequest } = useBulkNotice()

const content = ref('')
const position = ref('end')
const scope = ref(props.ids.length > 0 ? 'selected' : 'workspace')
const preview = ref(null)
const previewing = ref(false)
const previewError = ref(null)
let previewGeneration = 0
let reviewedPayload = null

const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => close(value),
})

const locked = computed(() => ['starting', 'running'].includes(state.value))

const trimmedContent = computed(() => content.value.trim())

const failedCount = computed(() => (Array.isArray(job.value?.failed) ? job.value.failed.length : 0))

const positionItems = computed(() => [
  { value: 'end', label: t('dashboard.notice.position_end') },
  { value: 'start', label: t('dashboard.notice.position_start') },
])

const scopeItems = computed(() => [
  { value: 'selected', label: t('dashboard.notice.scope_selected', { count: props.ids.length }) },
  { value: 'workspace', label: t('dashboard.notice.scope_workspace') },
])

watch([content, position, scope, () => JSON.stringify(props.ids), () => props.workspaceId], () => {
  previewGeneration++
  reviewedPayload = null
  preview.value = null
  previewError.value = null
  previewing.value = false
}, { flush: 'sync' })

/**
 * Closing is what releases the selection — see BulkReplaceTextModal for why
 * this cannot be a watcher: the parent unmounts this component the moment the
 * flag flips.
 */
function close(open) {
  if (!open && state.value === 'completed') {
    emit('done')
  }

  emit('update:modelValue', open)
}

onBeforeUnmount(() => {
  previewGeneration++
  reset()
})

watch(state, (value) => {
  if (value !== 'completed') return

  if (props.workspaceId) {
    queryClient.invalidateQueries({ queryKey: ['forms', 'list', props.workspaceId] })
  }
})

const canApply = computed(() =>
  !locked.value
  && !!trimmedContent.value
  && (scope.value === 'workspace' || props.ids.length > 0)
  && preview.value !== null
  && preview.value.will_change > 0
)

function payload() {
  return {
    content: noticeContentToHtml(trimmedContent.value),
    position: position.value,
    scope: scope.value,
    ids: scope.value === 'selected' ? [...props.ids] : undefined,
  }
}

function runPreview() {
  if (!props.workspaceId || !trimmedContent.value) return

  previewing.value = true
  preview.value = null
  previewError.value = null
  const generation = ++previewGeneration
  const submittedPayload = payload()

  previewRequest(props.workspaceId, submittedPayload)
    .then((response) => {
      if (generation !== previewGeneration) return
      reviewedPayload = submittedPayload
      preview.value = response
    })
    .catch((cause) => {
      if (generation !== previewGeneration) return
      preview.value = null
      previewError.value = readableServerMessage(cause, { locale: locale.value }) || t('dashboard.notice.error')
    })
    .finally(() => {
      if (generation === previewGeneration) previewing.value = false
    })
}

function apply() {
  if (!props.workspaceId || !canApply.value) return

  run(props.workspaceId, { ...reviewedPayload, expected_revisions: preview.value.expected_revisions })
}
</script>
