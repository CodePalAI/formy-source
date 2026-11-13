<template>
  <section
    class="rounded-2xl border border-ink-200/80 bg-white"
    aria-labelledby="studio-ambiguous-title"
    data-testid="studio-ambiguous"
  >
    <div class="flex flex-col gap-3 p-4 sm:p-5">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h2 id="studio-ambiguous-title" class="text-base font-semibold text-ink-900">{{ t('studio.plan.ambiguous.title') }}</h2>
          <p v-if="summary" class="mt-0.5 text-sm text-ink-600">
            {{ t('studio.plan.ambiguous.summary_total', { count: formatCount(summary.total) }, summary.total) }}
            <template v-if="summary.undecided">
              · <span class="font-medium text-amber-800">{{ t('studio.plan.ambiguous.summary_undecided', { count: formatCount(summary.undecided) }, summary.undecided) }}</span>
            </template>
          </p>
        </div>
        <UButton
          v-if="!unavailable && (summary?.total ?? occurrences.length)"
          color="primary"
          variant="soft"
          class="text-brand-700"
          icon="i-heroicons-check-circle"
          :loading="accepting"
          :disabled="disabled"
          :label="contextClass === 'legal_instrument' ? t('studio.plan.ambiguous.accept_legal') : t('studio.plan.ambiguous.accept_all')"
          data-testid="studio-ambiguous-accept-all"
          @click="acceptSuggestions"
        />
      </div>

      <p class="max-w-3xl text-sm leading-6 text-ink-600">{{ t('studio.plan.ambiguous.intro') }}</p>

      <p
        v-if="listStatus === 'classifying'"
        class="flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900 ring-1 ring-inset ring-brand-100"
        role="status"
        data-testid="studio-ambiguous-classifying"
      >
        <UIcon name="i-heroicons-sparkles" class="h-4 w-4 shrink-0 text-brand-600 motion-safe:animate-pulse" aria-hidden="true" />
        {{ t('studio.plan.ambiguous.classifying') }}
      </p>
      <p v-else-if="listStatus === 'failed'" class="text-sm text-amber-900" role="status">
        {{ t('studio.plan.ambiguous.classify_failed') }}
      </p>

      <div v-if="!unavailable" class="inline-flex w-fit flex-wrap rounded-lg bg-ink-100 p-0.5" role="group" :aria-label="t('studio.plan.ambiguous.title')">
        <button
          v-for="option in filterOptions"
          :key="option.value"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold t-fast"
          :class="filter === option.value ? 'bg-white text-ink-900 shadow-xs' : 'text-ink-600 hover:text-ink-900'"
          :aria-pressed="filter === option.value"
          :data-testid="`studio-ambiguous-filter-${option.value}`"
          @click="setFilter(option.value)"
        >
          <UIcon v-if="option.icon" :name="option.icon" class="h-3.5 w-3.5" aria-hidden="true" />
          {{ option.label }}
          <span v-if="option.count !== null" class="tabular-nums text-ink-500">{{ formatCount(option.count) }}</span>
        </button>
      </div>
    </div>

    <!-- The list of occurrences could not be loaded at all: fall back to the plan's patterns. -->
    <div v-if="unavailable" class="border-t border-ink-100 px-4 py-4 sm:px-5">
      <p class="text-sm text-ink-700">{{ t('studio.plan.ambiguous.unavailable') }}</p>
      <ul v-if="patterns.length" class="mt-3 flex flex-col gap-1.5">
        <li v-for="pattern in patterns" :key="pattern.id" class="text-sm text-ink-800" dir="auto">
          {{ t('studio.plan.ambiguous.pattern_note', { pattern: pattern.pattern, note: pattern.note || pattern.proposedReplace }) }}
        </li>
      </ul>
    </div>

    <DashboardErrorState
      v-else-if="isError && !occurrences.length"
      class="mx-4 mb-4 sm:mx-5"
      :title="t('studio.plan.ambiguous.load_error')"
      :loading="isFetching"
      @retry="refetch()"
    />

    <div v-else-if="isLoading" class="flex flex-col gap-2 border-t border-ink-100 p-4 sm:p-5" aria-busy="true">
      <USkeleton v-for="n in 3" :key="n" class="h-20 w-full rounded-xl" />
    </div>

    <p v-else-if="!occurrences.length" class="border-t border-ink-100 px-4 py-5 text-sm text-ink-600 sm:px-5">
      {{ filter === 'all' ? t('studio.plan.ambiguous.empty') : t('studio.plan.ambiguous.empty_filter') }}
    </p>

    <ul v-else class="divide-y divide-ink-100 border-t border-ink-100" :class="{ 'opacity-60': isPlaceholderData }">
      <li
        v-for="occurrence in occurrences"
        :key="occurrence.id"
        class="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start sm:px-5"
        :data-testid="`studio-occurrence-${occurrence.id}`"
      >
        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-500">
            <span class="max-w-[16rem] truncate font-medium text-ink-700" dir="auto" :title="occurrence.document?.title">{{ occurrence.document?.title }}</span>
            <bdi v-if="occurrence.document?.form_code" class="tabular-nums">{{ occurrence.document.form_code }}</bdi>
            <span v-if="occurrence.page">{{ t('studio.plan.ambiguous.page', { page: occurrence.page }) }}</span>
            <span
              v-if="occurrence.contextClass"
              class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium ring-1 ring-inset"
              :class="classTone(occurrence.contextClass)"
            >
              <UIcon :name="classIcon(occurrence.contextClass)" class="h-3.5 w-3.5" aria-hidden="true" />
              {{ t(`studio.plan.ambiguous.classes.${occurrence.contextClass}`) }}
            </span>
          </p>

          <p class="mt-1.5 text-[0.9375rem] leading-7 text-ink-800" dir="rtl">
            <span class="text-ink-400" aria-hidden="true">…</span>{{ occurrence.before }}
            <mark class="rounded px-0.5 font-semibold text-ink-900" :class="occurrence.protected ? 'bg-ink-100 ring-1 ring-inset ring-ink-300' : 'bg-amber-100 ring-1 ring-inset ring-amber-300'">{{ occurrence.match }}</mark>
            {{ occurrence.after }}<span class="text-ink-400" aria-hidden="true">…</span>
          </p>

          <p v-if="occurrence.protected" class="mt-1 text-xs text-ink-600">{{ t('studio.plan.ambiguous.protected_hint') }}</p>
          <p v-else-if="occurrence.suggestion" class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-600">
            <UIcon name="i-heroicons-sparkles" class="h-3.5 w-3.5 text-brand-500" aria-hidden="true" />
            <span class="font-medium text-ink-800">
              {{ occurrence.suggestion.decision === 'keep'
                ? t('studio.plan.ambiguous.suggestion_keep')
                : t('studio.plan.ambiguous.suggestion_replace', { replacement: occurrence.suggestion.replacement }) }}
            </span>
            <span v-if="occurrence.suggestion.reason" class="basis-full text-ink-500">{{ occurrence.suggestion.reason }}</span>
          </p>
          <p v-else class="mt-1 flex items-center gap-1.5 text-xs text-ink-500">
            <UIcon name="i-heroicons-clock" class="h-3.5 w-3.5" aria-hidden="true" />
            {{ t('studio.plan.ambiguous.awaiting_suggestion') }}
          </p>
        </div>

        <div class="shrink-0">
          <span
            v-if="occurrence.protected"
            class="inline-flex items-center gap-1.5 rounded-lg bg-ink-50 px-2.5 py-1.5 text-xs font-semibold text-ink-700 ring-1 ring-inset ring-ink-200"
            data-testid="studio-occurrence-protected"
          >
            <UIcon name="i-heroicons-lock-closed" class="h-4 w-4" aria-hidden="true" />
            {{ t('studio.plan.ambiguous.protected') }}
          </span>
          <div
            v-else
            class="inline-flex rounded-lg bg-ink-100 p-0.5"
            role="radiogroup"
            :aria-label="occurrence.document?.title ? t('studio.plan.ambiguous.decision_aria', { match: occurrence.match, title: occurrence.document.title }) : t('studio.plan.ambiguous.decision_aria_untitled', { match: occurrence.match })"
          >
            <button
              v-for="choice in ['replace', 'keep']"
              :key="choice"
              type="button"
              role="radio"
              class="relative inline-flex min-w-16 items-center justify-center gap-1 rounded-md px-3 py-1.5 text-xs font-semibold t-fast disabled:opacity-60"
              :class="decisionClass(occurrence, choice)"
              :aria-checked="effectiveDecision(occurrence) === choice"
              :disabled="disabled"
              @click="decide(occurrence, choice)"
            >
              <UIcon
                v-if="effectiveDecision(occurrence) === choice"
                name="i-heroicons-check"
                class="h-3.5 w-3.5"
                aria-hidden="true"
              />
              {{ t(`studio.plan.ambiguous.${choice}`) }}
            </button>
          </div>
        </div>
      </li>
    </ul>

    <div v-if="!unavailable && lastPage > 1" class="flex justify-center border-t border-ink-100 px-4 py-3">
      <UPagination v-model:page="page" :total="total" :items-per-page="perPage" :sibling-count="1" size="sm" />
    </div>
  </section>
</template>

<script setup>
/**
 * Occurrences the rules cannot decide by grammar alone — a bare "המוסד", a
 * name inside a legal instrument — each shown in its sentence, with the AI's
 * suggestion and a two-way choice. The names of laws are protected and offer
 * no choice at all: they are never replaced, whatever anyone clicks.
 */
import { computed, ref, watch } from 'vue'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import { useStudioOccurrences } from '~/composables/studio/useStudioRun'
import { count as formatNumberLocal } from '~/lib/studio/format'
import { readableServerMessage } from '~/lib/server-message'

const props = defineProps({
  workspaceId: { type: [String, Number], required: true },
  runId: { type: String, required: true },
  rules: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  /**
   * Saves a change to the plan through the run page, which keeps the run's
   * plan hash (decisions are part of it) and re-reads this list.
   */
  save: { type: Function, required: true },
})

const { t, locale } = useI18n()
const alert = useAlert()

const filter = ref('all')
const page = ref(1)
const overrides = ref({})
const accepting = ref(false)

const contextClass = computed(() => (filter.value === 'legal' ? 'legal_instrument' : null))
const decisionFilter = computed(() => (filter.value === 'undecided' ? 'undecided' : null))

const {
  query, occurrences: rawOccurrences, summary, status: listStatus, total, lastPage, perPage, unavailable,
} = useStudioOccurrences(() => props.workspaceId, () => props.runId, {
  contextClass,
  decision: decisionFilter,
  page,
  perPage: 8,
})

const { isLoading, isError, isFetching, isPlaceholderData, refetch } = query

const occurrences = computed(() => rawOccurrences.value.map(occurrence => ({
  ...occurrence,
  decision: overrides.value[occurrence.id] ?? occurrence.decision,
})))

const patterns = computed(() => props.rules.flatMap(rule => rule.ambiguous ?? []))

const filterOptions = computed(() => [
  { value: 'all', label: t('studio.plan.ambiguous.filters.all'), count: summary.value?.total ?? null },
  { value: 'legal', label: t('studio.plan.ambiguous.filters.legal'), icon: 'i-heroicons-scale', count: summary.value?.legal ?? null },
  { value: 'undecided', label: t('studio.plan.ambiguous.filters.undecided'), count: summary.value?.undecided ?? null },
])

watch(filter, () => { page.value = 1 })

function setFilter(value) {
  filter.value = value
}

function effectiveDecision(occurrence) {
  return occurrence.decision ?? null
}

function decisionClass(occurrence, choice) {
  const decided = effectiveDecision(occurrence)
  if (decided === choice) {
    return choice === 'replace' ? 'bg-white text-brand-800 shadow-xs ring-1 ring-brand-300' : 'bg-white text-ink-900 shadow-xs ring-1 ring-ink-300'
  }
  if (!decided && occurrence.suggestion?.decision === choice) {
    return 'text-ink-800 hover:bg-white/70 underline decoration-dotted decoration-brand-400 underline-offset-4'
  }
  return 'text-ink-600 hover:bg-white/70 hover:text-ink-900'
}

function classTone(contextClass) {
  return {
    brand_reference: 'bg-ink-50 text-ink-700 ring-ink-200',
    legal_instrument: 'bg-amber-50 text-amber-900 ring-amber-200',
    law_citation: 'bg-ink-100 text-ink-800 ring-ink-300',
    other_entity: 'bg-ink-50 text-ink-600 ring-ink-200',
  }[contextClass] ?? 'bg-ink-50 text-ink-700 ring-ink-200'
}

function classIcon(contextClass) {
  return {
    brand_reference: 'i-heroicons-building-office-2',
    legal_instrument: 'i-heroicons-scale',
    law_citation: 'i-heroicons-lock-closed',
    other_entity: 'i-heroicons-user-group',
  }[contextClass] ?? 'i-heroicons-tag'
}

function decide(occurrence, choice) {
  if (props.disabled || occurrence.protected) return
  const previous = overrides.value[occurrence.id]
  overrides.value = { ...overrides.value, [occurrence.id]: choice }

  props.save({ decisions: { [occurrence.id]: choice } })
    .catch((cause) => {
      const next = { ...overrides.value }
      if (previous === undefined) delete next[occurrence.id]
      else next[occurrence.id] = previous
      overrides.value = next
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.plan.ambiguous.decision_error'))
    })
}

function acceptSuggestions() {
  if (accepting.value || props.disabled) return
  accepting.value = true
  const body = { accept_suggestions: contextClass.value ? { class: contextClass.value } : {} }

  props.save(body)
    .then(() => {
      overrides.value = {}
      alert.success(t('studio.plan.ambiguous.accepted'), 4000)
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.plan.ambiguous.decision_error'))
    })
    .finally(() => {
      accepting.value = false
    })
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}
</script>
