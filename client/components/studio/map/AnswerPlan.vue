<template>
  <div ref="root" class="answer-plan" data-testid="studio-answer-plan">
    <!-- Beside an open dock, which shows the steps, the line stays quiet -->
    <p v-if="compiling && docked" class="sr-only" role="status">{{ t('studio.plan.planning.title') }}</p>

    <p v-else-if="compiling" class="flex items-center gap-2 text-sm text-ink-700" role="status">
      <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 shrink-0 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
      {{ t('studio.answer.plan_compiling') }}
    </p>

    <!-- Beside an open dock, which holds the rest (its counts too, from the forms on the map): only where the change stands -->
    <p v-else-if="run && docked && !failed" class="sr-only" role="status" data-testid="studio-answer-plan-state">{{ leadLabel }}</p>

    <p v-else-if="failed" class="flex items-start gap-2 text-sm text-red-800" role="alert">
      <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span dir="auto">{{ planError || t('studio.answer.plan_failed') }}</span>
    </p>

    <div v-else-if="run" class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p class="flex flex-wrap items-baseline gap-x-2 text-sm text-ink-800">
        <!-- The request's own status: said once here, when it starts and ends. -->
        <span class="font-semibold text-ink-900" role="status">{{ leadLabel }}</span>
        <!-- Finished, the line names what waits, not the changes again -->
        <template v-if="phase !== 'finished'">
          <span aria-hidden="true" class="text-ink-300">·</span>
          <span class="tabular-nums">{{ enabledRules ? t('studio.answer.plan_changes', { count: formatCount(enabledRules) }, enabledRules) : t('studio.answer.plan_changes_none') }}</span>
        </template>
        <template v-if="phase !== 'finished'">
          <!-- On a phone the reach takes a line of its own, so no dot is left hanging -->
          <span aria-hidden="true" class="text-ink-300 max-sm:hidden">·</span>
          <!-- How many it is expected to change, of those it looks at, when every change names its forms -->
          <span v-if="reach !== null && reach === run.documentCount" class="tabular-nums max-sm:basis-full">{{ t('studio.dock.reach_all', { count: formatCount(reach) }, reach) }}</span>
          <span v-else-if="reach !== null" class="tabular-nums max-sm:basis-full">{{ reach === 0 ? t('studio.dock.reach_none') : t('studio.dock.reach', { count: formatCount(reach), total: formatCount(run.documentCount) }, reach) }}</span>
          <span v-else class="tabular-nums max-sm:basis-full">{{ t('studio.answer.plan_documents', { count: formatCount(run.documentCount) }, run.documentCount) }}</span>
        </template>
        <!-- Finished with forms still waiting for a person: how many, so closing the panel loses nothing -->
        <template v-if="phase === 'finished' && awaiting">
          <span aria-hidden="true" class="text-ink-300">·</span>
          <span class="tabular-nums text-amber-900" data-testid="studio-answer-plan-awaiting">{{ t('studio.answer.plan_awaiting', { count: formatCount(awaiting) }, awaiting) }}</span>
        </template>
      </p>
      <!-- Once it runs, the one way to the request: its page, or, in the
           one-panel flow, the dock beside the map (when it is closed). -->
      <UButton
        v-if="started && inline && !docked"
        color="primary"
        variant="soft"
        size="sm"
        class="text-brand-700 max-sm:min-h-11"
        icon="i-heroicons-arrows-right-left"
        :label="phase === 'finished' ? t('studio.answer.plan_back') : openLabel"
        data-testid="studio-answer-plan-open"
        @click="emit('open-dock')"
      />
      <UButton
        v-else-if="started && !inline"
        :to="{ name: 'studio-runs-id', params: { id: run.id } }"
        color="primary"
        size="sm"
        class="text-white max-sm:min-h-11"
        trailing-icon="i-heroicons-arrow-left"
        :ui="{ trailingIcon: 'ltr:-scale-x-100' }"
        :label="openLabel"
        data-testid="studio-answer-plan-open"
      />
      <!-- Before it runs, the docked מתווה is the way on; closed, this brings it back. -->
      <UButton
        v-else-if="!docked"
        color="primary"
        variant="soft"
        size="sm"
        class="text-brand-700 max-sm:min-h-11"
        icon="i-heroicons-sparkles"
        :label="t('studio.answer.plan_open')"
        data-testid="studio-answer-plan-open"
        @click="emit('open-dock')"
      />
    </div>
  </div>
</template>

<script setup>
/**
 * A change, as one line: while the מתווה is written, then what it does in
 * numbers (changes, and the forms it looks at). Beside the open dock, which
 * holds all of that, the line says only where the change stands. Before it
 * runs, the מתווה docked beside the map is the way on, and this line brings
 * it back once closed. Once it runs, the line says so and is the one way to
 * the change. Nothing runs from here.
 */
import { computed, ref } from 'vue'
import { useStudioRun } from '~/composables/studio/useStudioRun'
import { planReach } from '~/lib/studio/plan'
import { count as formatNumberLocal } from '~/lib/studio/format'

const props = defineProps({
  workspaceId: { type: [String, Number], default: null },
  runId: { type: String, required: true },
  /** The מתווה is open beside the map. */
  docked: { type: Boolean, default: false },
  /** The one-panel flow: the run and its results stay in the dock, not on the request's page. */
  inline: { type: Boolean, default: false },
})

const emit = defineEmits(['open-dock'])

const { t, locale } = useI18n()
const { run, phase } = useStudioRun(() => props.workspaceId, () => props.runId)
const root = ref(null)

const compiling = computed(() => !run.value || phase.value === 'planning')
const failed = computed(() => phase.value === 'plan_failed')
const planError = computed(() => run.value?.planError ?? '')
const enabledRules = computed(() => (run.value?.plan?.rules ?? []).filter(rule => rule.enabled).length)
const reach = computed(() => planReach(run.value?.plan?.rules ?? []))
const awaiting = computed(() => (phase.value === 'finished' && run.value?.status !== 'rolled_back' ? Number(run.value?.counts?.awaiting_review) || 0 : 0))

const started = computed(() => phase.value === 'running' || phase.value === 'finished')
// An undone change says so, so the line over the resting map never reads as if it went through
const leadLabel = computed(() => (run.value?.status === 'rolled_back'
  ? t('studio.results.title.rolled_back')
  : ({
      running: t('studio.run_banner.running'),
      finished: t('studio.run_banner.finished'),
    }[phase.value] ?? t('studio.answer.plan_ready'))))
const openLabel = computed(() => ({
  running: t('studio.run_banner.open'),
  finished: t('studio.run_banner.review'),
}[phase.value] ?? t('studio.answer.plan_open')))

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}

/** Focus the line's way on, when it has one; says whether it did. */
function focusButton() {
  const button = root.value?.querySelector('[data-testid="studio-answer-plan-open"]')
  if (!button) return false
  button.focus()
  return true
}

defineExpose({ focusButton })
</script>
