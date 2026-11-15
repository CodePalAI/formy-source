<template>
  <UModal
    v-model:open="isOpen"
    :title="$t('dashboard.replace.title')"
    :description="$t('dashboard.replace.subtitle')"
    :ui="{ content: 'sm:max-w-2xl', title: 'text-lg font-semibold text-ink-900', description: 'text-sm text-ink-600' }"
    :content="{ dir: direction }"
  >
    <template #body>
      <div class="flex flex-col gap-4" data-testid="bulk-replace-body">
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField :label="$t('dashboard.replace.search_label')" name="search">
            <UInput
              v-model="search"
              :dir="fieldDir(search)"
              :placeholder="$t('dashboard.replace.search_placeholder')"
              :disabled="locked"
              data-testid="bulk-replace-search"
              class="w-full"
            />
          </UFormField>

          <UFormField
            :label="$t('dashboard.replace.replace_label')"
            :help="$t('dashboard.replace.replace_hint')"
            name="replace"
          >
            <UInput
              v-model="replacement"
              :dir="fieldDir(replacement)"
              :placeholder="$t('dashboard.replace.replace_placeholder')"
              :disabled="locked"
              data-testid="bulk-replace-with"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
          <UCheckbox
            v-model="matchCase"
            :label="$t('dashboard.replace.match_case')"
            :disabled="locked"
            data-testid="bulk-replace-match-case"
          />

          <URadioGroup
            v-model="scope"
            :items="scopeItems"
            :disabled="locked"
            :aria-label="$t('dashboard.replace.scope_label')"
            orientation="horizontal"
            data-testid="bulk-replace-scope"
          />
        </div>

        <p class="text-xs leading-relaxed text-ink-500">
          {{ $t('dashboard.replace.html_note') }}
        </p>

        <div
          v-if="preview"
          class="rounded-xl border border-ink-200 bg-ink-50/60 p-3"
          data-testid="bulk-replace-preview"
        >
          <p v-if="preview.total_matches === 0" class="text-sm text-ink-600">
            {{ $t('dashboard.replace.preview_empty') }}
          </p>

          <template v-else>
            <p class="text-sm font-medium text-ink-800">
              {{ $t('dashboard.replace.preview_summary', {
                matches: preview.total_matches,
                forms: preview.matched_forms,
              }, preview.matched_forms) }}
            </p>

            <ul class="mt-2.5 flex max-h-56 flex-col gap-2.5 overflow-y-auto">
              <li v-for="form in preview.sample" :key="form.id" class="rounded-lg bg-white p-2.5 shadow-xs">
                <div class="flex items-baseline justify-between gap-2">
                  <span class="truncate text-sm font-medium text-ink-800">{{ form.title }}</span>
                  <span class="shrink-0 text-xs text-ink-500 tabular-nums">
                    {{ $t('dashboard.replace.preview_matches', { count: form.matches }, form.matches) }}
                  </span>
                </div>
                <p
                  v-for="(snippet, index) in form.snippets"
                  :key="index"
                  class="mt-1 truncate text-xs text-ink-600"
                  dir="auto"
                >
                  <span>{{ snippet.before }}</span>
                  <mark class="rounded-sm bg-amber-200/70 px-0.5 text-ink-900">{{ snippet.match }}</mark>
                  <span>{{ snippet.after }}</span>
                </p>
              </li>
            </ul>

            <p v-if="preview.sample_truncated" class="mt-2 text-xs text-ink-500">
              {{ $t('dashboard.replace.preview_truncated', { count: preview.sample.length }) }}
            </p>
          </template>
        </div>

        <div v-if="state === 'running' || state === 'starting'" class="flex flex-col gap-1.5" data-testid="bulk-replace-progress">
          <UProgress :model-value="progress" />
          <p class="text-xs text-ink-500 tabular-nums">
            {{ $t('dashboard.replace.progress', { processed: job?.processed ?? 0, total: job?.total ?? 0 }) }}
          </p>
        </div>

        <div
          v-if="state === 'completed'"
          class="rounded-xl border border-emerald-200 bg-emerald-50 p-3"
          data-testid="bulk-replace-result"
        >
          <p class="text-sm font-medium text-emerald-900">
            {{ $t('dashboard.replace.done', { count: job?.updated ?? 0 }, job?.updated ?? 0) }}
            <span v-if="job?.replacements" class="font-normal">
              · {{ $t('dashboard.replace.done_replacements', { count: job.replacements }, job.replacements) }}
            </span>
          </p>
          <p v-if="job?.skipped" class="mt-1 text-xs text-emerald-800">
            {{ $t('dashboard.replace.done_skipped', { count: job.skipped }) }}
          </p>
          <p v-if="failedCount" class="mt-1 text-xs text-amber-700">
            {{ $t('dashboard.replace.done_failed', { count: failedCount }, failedCount) }}
          </p>
          <template v-if="job?.updated">
            <p class="mt-2 text-xs leading-relaxed text-emerald-800">
              {{ $t('dashboard.replace.undo_hint') }}
            </p>
            <BulkUndoButton :workspace-id="workspaceId" :batch-id="job?.job_id" />
          </template>
        </div>

        <p v-if="previewError" class="text-sm text-red-600" data-testid="bulk-replace-preview-error">
          {{ previewError }}
        </p>

        <p v-if="state === 'failed'" class="text-sm text-red-600" data-testid="bulk-replace-error">
          {{ error || $t('dashboard.replace.error') }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full items-center justify-end gap-2">
        <UButton color="neutral" variant="ghost" :disabled="locked" @click="isOpen = false">
          {{ $t('dashboard.replace.close') }}
        </UButton>
        <UButton
          color="neutral"
          variant="soft"
          :loading="previewing"
          :disabled="!search || locked"
          data-testid="bulk-replace-preview-button"
          @click="runPreview"
        >
          {{ previewing ? $t('dashboard.replace.previewing') : $t('dashboard.replace.preview') }}
        </UButton>
        <UButton
          color="primary"
          :loading="locked"
          :disabled="!canApply"
          data-testid="bulk-replace-apply"
          @click="apply"
        >
          {{ locked ? $t('dashboard.replace.applying') : $t('dashboard.replace.apply') }}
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
import { useBulkTextReplace } from '~/composables/query/forms/useBulkFormJobs'
import BulkUndoButton from '~/components/pages/home/BulkUndoButton.vue'
import { readableServerMessage } from '~/lib/server-message'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  ids: { type: Array, default: () => [] },
  workspaceId: { type: [Number, String, null], default: null },
})

const emit = defineEmits(['update:modelValue', 'done'])

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const queryClient = useQueryClient()
const { state, job, error, progress, run, reset, preview: previewRequest } = useBulkTextReplace()

const search = ref('')
const replacement = ref('')
const matchCase = ref(true)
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

/**
 * While a replacement is in flight the inputs are frozen. Editing the search
 * term mid-run would describe a job other than the one actually running.
 */
const locked = computed(() => ['starting', 'running'].includes(state.value))

const failedCount = computed(() => (Array.isArray(job.value?.failed) ? job.value.failed.length : 0))

const scopeItems = computed(() => [
  { value: 'selected', label: t('dashboard.replace.scope_selected', { count: props.ids.length }) },
  { value: 'workspace', label: t('dashboard.replace.scope_workspace') },
])

// The preview is only true for the search it was run with, so any change to
// what would be searched — including the selection it is scoped to — discards
// it rather than leaving a stale count on screen next to an Apply button.
watch([search, replacement, matchCase, scope, () => JSON.stringify(props.ids), () => props.workspaceId], () => {
  previewGeneration++
  reviewedPayload = null
  preview.value = null
  previewError.value = null
  previewing.value = false
}, { flush: 'sync' })

/**
 * Closing is what releases the selection, not completing.
 *
 * Done here rather than in a watcher because this component is mounted only
 * while open: the parent unmounts it as soon as the flag flips, and a watcher
 * scheduled for after that never runs. Holding the selection until the user
 * has read the result is the only reason the result stays on screen at all.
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

  // Titles, tags and counts all derive from the forms this job just rewrote.
  // Refreshed here rather than by the parent, because the action bar unmounts
  // the moment the selection clears — and the selection is deliberately kept
  // until the user has read the result and closed this dialog.
  if (props.workspaceId) {
    queryClient.invalidateQueries({ queryKey: ['forms', 'list', props.workspaceId] })
  }
})

const canApply = computed(() =>
  !locked.value
  && !!search.value
  && (scope.value === 'workspace' || props.ids.length > 0)
  && preview.value !== null
  && preview.value.total_matches > 0
)

function payload() {
  return {
    search: search.value,
    replace: replacement.value,
    match_case: matchCase.value,
    scope: scope.value,
    ids: scope.value === 'selected' ? [...props.ids] : undefined,
  }
}

function runPreview() {
  if (!props.workspaceId || !search.value) return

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
      // Named rather than swallowed: a Preview button that does nothing at all
      // reads as a broken feature, and the usual causes here — a rate limit, a
      // lost session — are ones the user can act on.
      previewError.value = readableServerMessage(cause, { locale: locale.value }) || t('dashboard.replace.error')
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
