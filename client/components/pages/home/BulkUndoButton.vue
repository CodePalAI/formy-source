<template>
  <div class="mt-2.5" data-testid="bulk-undo">
    <UButton
      v-if="state === 'idle'"
      color="neutral"
      variant="soft"
      size="xs"
      icon="i-heroicons-arrow-uturn-left"
      :label="$t('dashboard.undo.cta')"
      :loading="previewing"
      data-testid="bulk-undo-cta"
      @click="start"
    />

    <div v-else-if="busy" class="flex flex-col gap-1.5" data-testid="bulk-undo-progress">
      <UProgress :model-value="progress" size="sm" />
      <p class="text-xs text-ink-600">{{ $t('dashboard.undo.running') }}</p>
    </div>

    <p v-else-if="state === 'completed'" class="text-xs font-medium text-emerald-800" data-testid="bulk-undo-done">
      {{ $t('dashboard.undo.done', { count: job?.restored ?? 0 }, job?.restored ?? 0) }}
      <span v-if="job?.missing" class="block font-normal text-amber-700">
        {{ $t('dashboard.undo.done_missing', { count: job.missing }, job.missing) }}
      </span>
    </p>
    <p v-if="previewError" class="text-xs text-red-600" role="alert">{{ previewError }}</p>
    <p v-if="job?.failed?.length" class="text-xs text-amber-700" role="status">
      {{ $t('dashboard.bulk.partial', { updated: job.restored ?? 0, failed: job.failed.length }) }}
    </p>

    <p v-else-if="state === 'failed'" class="text-xs text-red-600" data-testid="bulk-undo-error">
      {{ error || $t('dashboard.undo.error') }}
    </p>
  </div>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { useQueryClient } from '@tanstack/vue-query'
import { useBulkUndo } from '~/composables/query/forms/useBulkFormJobs'
import { readableServerMessage } from '~/lib/server-message'

/**
 * Formy — the way back out of a bulk change.
 *
 * Offered beside the result of the run it reverses rather than as a separate
 * screen, because the moment somebody wants it is the moment they read what
 * just happened. Shared by every bulk dialog so the wording, the progress and
 * the honesty about what could not be restored are the same everywhere.
 */

const props = defineProps({
  workspaceId: { type: [Number, String, null], default: null },
  /** The completed run to reverse; its job id is the marker on its snapshots. */
  batchId: { type: [String, null], default: null },
})

const emit = defineEmits(['reverted'])

const queryClient = useQueryClient()
const { state, job, error, busy, progress, run, reset, preview } = useBulkUndo()
const { t } = useI18n()
const alert = useAlert()
const previewing = ref(false)
const previewError = ref('')
let generation = 0

function start() {
  if (!props.workspaceId || !props.batchId || previewing.value) return
  const target = { workspaceId: props.workspaceId, batchId: props.batchId, generation: ++generation }
  previewing.value = true
  previewError.value = ''
  preview(target.workspaceId, { batch_id: target.batchId })
    .then((response) => {
      if (target.generation !== generation) return
      alert.confirm(t('dashboard.undo.confirm', { count: response.forms, conflicts: response.conflicts }), () => {
        if (target.generation !== generation) return
        run(target.workspaceId, { batch_id: target.batchId, expected_revisions: response.expected_revisions })
      })
    })
    .catch((cause) => {
      if (target.generation === generation) previewError.value = readableServerMessage(cause) || t('dashboard.undo.error')
    })
    .finally(() => {
      if (target.generation === generation) previewing.value = false
    })
}

// The dashboard behind the dialog is showing the text that has just been put
// back, so it has to be refetched rather than left to go stale.
watch(state, (value) => {
  if (value !== 'completed') return
  if (props.workspaceId) {
    queryClient.invalidateQueries({ queryKey: ['forms', 'list', props.workspaceId] })
  }
  emit('reverted')
})

// A new run in the same dialog must not inherit the previous one's outcome.
function resetSelection() {
  generation++
  previewing.value = false
  previewError.value = ''
  reset()
}
watch([() => props.batchId, () => props.workspaceId], resetSelection, { flush: 'sync' })
onBeforeUnmount(resetSelection)
</script>
