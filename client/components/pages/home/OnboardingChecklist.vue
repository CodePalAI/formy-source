<template>
  <section
    v-if="visible"
    class="relative overflow-hidden rounded-2xl border border-brand-100 bg-brand-50/40 p-5"
    data-testid="dashboard-onboarding"
  >
    <button
      type="button"
      class="absolute top-3 flex h-8 w-8 items-center justify-center rounded-lg text-ink-500 t-fast hover:bg-ink-50 hover:text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
      style="inset-inline-end: 0.75rem;"
      :aria-label="$t('dashboard.onboarding.dismiss')"
      :title="$t('dashboard.onboarding.dismiss')"
      @click="dismiss"
    >
      <UIcon name="i-heroicons-x-mark" class="h-4 w-4" />
    </button>

    <div class="flex items-center gap-3 pe-7">
      <span
        class="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white"
        aria-hidden="true"
      >
        <UIcon name="i-heroicons-rocket-launch" class="h-5 w-5" />
      </span>
      <div class="min-w-0">
        <h2 class="text-base font-semibold text-ink-900">{{ $t('dashboard.onboarding.title') }}</h2>
        <p class="text-xs text-ink-500">{{ $t('dashboard.onboarding.progress', { done: completedCount, total: steps.length }) }}</p>
      </div>
    </div>

    <!-- Progress bar -->
    <div
      class="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-ink-100"
      role="progressbar"
      :aria-label="$t('dashboard.onboarding.title')"
      :aria-valuenow="completedCount"
      :aria-valuemin="0"
      :aria-valuemax="steps.length"
    >
      <div
        class="h-full rounded-full bg-brand-500 t-default"
        :style="{ width: `${(completedCount / steps.length) * 100}%` }"
      />
    </div>

    <ul class="mt-4 flex flex-col gap-2.5">
      <li
        v-for="step in steps"
        :key="step.key"
        class="flex items-center gap-3"
      >
        <span
          class="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full t-fast"
          :class="step.done
            ? 'bg-emerald-500 text-white'
            : 'border border-dashed border-ink-300 text-ink-300'"
          aria-hidden="true"
        >
          <UIcon v-if="step.done" name="i-heroicons-check" class="h-3.5 w-3.5" />
          <span v-else class="h-1.5 w-1.5 rounded-full bg-ink-300" />
        </span>
        <span
          class="flex-1 text-sm"
          :class="step.done ? 'text-ink-500 line-through' : 'text-ink-700'"
        >{{ step.label }}</span>
        <NuxtLink
          v-if="!step.done && step.to"
          :to="step.to"
          class="text-xs font-medium text-brand-600 hover:text-brand-700"
        >{{ step.cta }}</NuxtLink>
        <button
          v-else-if="!step.done && step.key === 'publish'"
          type="button"
          class="rounded-md px-2 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-brand-500"
          @click="$emit('show-drafts')"
        >{{ step.cta }}</button>
        <button
          v-else-if="!step.done && step.key === 'collect' && (counts?.public ?? 0) > 0"
          type="button"
          class="min-h-11 shrink-0 rounded-md px-2 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-brand-500"
          data-testid="onboarding-collect-action"
          @click="$emit('show-public')"
        >{{ step.cta }}</button>
      </li>
    </ul>
    <p v-if="!steps[2].done" class="mt-3 text-xs leading-6 text-ink-600">
      {{ $t('dashboard.onboarding.steps.collect_hint') }}
    </p>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'

/**
 * Dashboard onboarding checklist. Steps are derived from live workspace state
 * (counts + stats) rather than stored progress, so they stay correct no matter
 * how the user got there. Auto-hides once every step is complete, and can be
 * manually dismissed (persisted in a cookie) at any time.
 */
const props = defineProps({
  counts: {
    type: Object,
    default: () => ({ all: 0, public: 0, draft: 0 }),
  },
  stats: {
    type: Object,
    default: () => ({ forms: 0, submissions: 0, views: 0 }),
  },
})
defineEmits(['show-drafts', 'show-public'])

const { t } = useI18n()

const dismissed = useCookie('formy_onboarding_dismissed', {
  default: () => false,
  maxAge: 60 * 60 * 24 * 180,
})

const steps = computed(() => [
  {
    key: 'create',
    label: t('dashboard.onboarding.steps.create'),
    done: (props.counts?.all ?? 0) > 0,
    to: { name: 'forms-create' },
    cta: t('dashboard.onboarding.steps.create_cta'),
  },
  {
    key: 'publish',
    label: t('dashboard.onboarding.steps.publish'),
    done: (props.counts?.public ?? 0) > 0,
    to: null,
    cta: t('dashboard.onboarding.steps.publish_cta'),
  },
  {
    key: 'collect',
    label: t('dashboard.onboarding.steps.collect'),
    done: (props.stats?.submissions ?? 0) > 0,
    to: null,
    cta: t('dashboard.onboarding.steps.collect_cta'),
  },
])

const completedCount = computed(() => steps.value.filter((s) => s.done).length)
const allDone = computed(() => completedCount.value === steps.value.length)

const justDismissed = ref(false)
const visible = computed(() => !allDone.value && !dismissed.value && !justDismissed.value)

function dismiss() {
  justDismissed.value = true
  dismissed.value = true
}
</script>
