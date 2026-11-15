<template>
  <section class="flex flex-col gap-5" aria-labelledby="studio-progress-title" data-testid="studio-progress">
    <!-- Beside the map: the column's width (16rem at 1280), also where the dock spans the page, as the results keep it -->
    <div :class="docked ? 'max-xl:max-w-[16rem]' : 'rounded-2xl border border-ink-200/80 bg-white p-5 sm:p-6'">
      <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div class="min-w-0">
          <h2 id="studio-progress-title" class="flex items-center gap-2 text-base font-semibold text-ink-900">
            <UIcon name="i-heroicons-arrow-path" class="h-5 w-5 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
            {{ t('studio.progress.title') }}
          </h2>
          <p class="mt-2 flex items-baseline gap-3">
            <span v-if="!docked" class="text-4xl font-semibold leading-none tabular-nums text-ink-900"><bdi>{{ t('studio.progress.percent', { value: percent }) }}</bdi></span>
            <span class="text-sm tabular-nums text-ink-600">{{ t('studio.progress.counted', { done: formatCount(counts.done), total: formatCount(counts.total) }, counts.total) }}</span>
          </p>
        </div>
        <p class="flex items-center gap-1.5 text-sm font-medium text-ink-700" data-testid="studio-progress-eta">
          <UIcon name="i-heroicons-clock" class="h-4 w-4 text-ink-400" aria-hidden="true" />
          {{ etaLabel }}
        </p>
      </div>

      <div
        class="mt-4 h-3 overflow-hidden rounded-full bg-ink-100"
        role="progressbar"
        :aria-valuenow="percent"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-label="t('studio.progress.title')"
        :aria-valuetext="t('studio.progress.counted', { done: counts.done, total: counts.total }, counts.total)"
      >
        <div class="flex h-full" :style="{ width: `${percent}%` }">
          <span
            v-for="segment in segments"
            :key="segment.key"
            class="h-full transition-[flex-grow] duration-700 ease-out motion-reduce:transition-none"
            :class="segment.class"
            :style="{ flexGrow: segment.value }"
          />
        </div>
      </div>

      <GradeCountList v-if="docked" class="mt-3" :counts="counts" @focus-grade="grade => emit('focus-grade', grade)" />
      <dl v-else class="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div
          v-for="grade in grades"
          :key="grade.key"
          class="rounded-xl border t-default"
          :class="[counts[grade.key] ? grade.box : 'border-ink-200 bg-white', docked ? 'px-2.5 py-2' : 'px-3.5 py-3']"
          :data-testid="`studio-progress-${grade.key}`"
        >
          <dt class="flex items-center gap-1.5 text-xs font-semibold" :class="counts[grade.key] ? grade.text : 'text-ink-600'">
            <UIcon :name="grade.icon" class="h-4 w-4" :class="grade.iconTone" aria-hidden="true" />
            {{ t(`studio.grades.${grade.key}.label`) }}
          </dt>
          <dd class="mt-1 font-semibold leading-none tabular-nums text-ink-900" :class="docked ? 'text-lg' : 'text-2xl'">{{ formatCount(counts[grade.key]) }}</dd>
        </div>
      </dl>

      <div class="flex flex-wrap items-center justify-between gap-3 border-t border-ink-100" :class="docked ? 'mt-3 pt-3' : 'mt-5 pt-4'">
        <p class="flex items-start gap-2 text-sm leading-6 text-ink-700">
          <UIcon :name="notifyEmail ? 'i-heroicons-envelope' : 'i-heroicons-moon'" class="mt-0.5 h-5 w-5 shrink-0 text-ink-400" aria-hidden="true" />
          {{ notifyEmail ? t('studio.progress.close_hint_email') : t('studio.progress.close_hint') }}
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <!-- The forms turn to their grades on the map while the change runs -->
          <UButton
            v-if="!docked"
            color="primary"
            variant="soft"
            class="text-brand-700 max-sm:min-h-11"
            icon="i-heroicons-squares-2x2"
            :to="{ name: 'studio' }"
            :label="t('studio.progress.watch_map')"
            data-testid="studio-progress-map"
          />
          <UButton
            v-if="canCancel"
            color="error"
            variant="ghost"
            class="text-red-700 max-sm:min-h-11"
            icon="i-heroicons-stop-circle"
            :loading="cancelling"
            :label="t('studio.progress.cancel')"
            data-testid="studio-progress-cancel"
            @click="confirmOpen = true"
          />
        </div>
      </div>
    </div>

    <section v-if="!docked" class="rounded-2xl border border-ink-200/80 bg-white" aria-labelledby="studio-recent-title">
      <h3 id="studio-recent-title" class="px-5 pb-2 pt-4 text-sm font-semibold text-ink-900">{{ t('studio.progress.recent') }}</h3>
      <p v-if="!recent.length" class="px-5 pb-5 text-sm text-ink-500">{{ t('studio.progress.waiting_first') }}</p>
      <TransitionGroup
        v-else
        tag="ul"
        class="divide-y divide-ink-100 border-t border-ink-100"
        enter-active-class="transition duration-300 ease-out motion-reduce:transition-none"
        enter-from-class="opacity-0 -translate-y-1"
      >
        <li v-for="item in recent" :key="item.id" class="flex items-center gap-3 px-5 py-2.5">
          <DocThumb :src="item.document?.thumbnail_url" :format="item.document?.format" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-medium text-ink-900" dir="auto" :title="item.document?.title">{{ item.document?.title }}</span>
            <!-- Why it waits for a person: read before deciding, so never cut -->
            <span v-if="item.reasons.length" class="block text-pretty text-xs leading-5 text-ink-600" dir="auto">{{ item.reasons[0] }}</span>
          </span>
          <bdi v-if="item.document?.form_code" class="hidden text-xs tabular-nums text-ink-500 sm:inline">{{ item.document.form_code }}</bdi>
          <GradeBadge :grade="item.grade" />
        </li>
      </TransitionGroup>
    </section>

    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>

    <UModal
      v-model:open="confirmOpen"
      :title="t('studio.progress.cancel_title')"
      :description="t('studio.progress.cancel_body')"
      :content="{ dir: direction }"
      :ui="{ title: 'text-lg font-semibold text-ink-900', description: 'text-sm leading-6 text-ink-700' }"
      @after:leave="returnFocusConfirmOpen"
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" :label="t('studio.progress.cancel_keep')" @click="confirmOpen = false" />
          <UButton
            color="error"
            class="bg-red-700 hover:bg-red-800"
            icon="i-heroicons-stop-circle"
            :loading="cancelling"
            :label="t('studio.progress.cancel_confirm')"
            data-testid="studio-progress-cancel-confirm"
            @click="cancel"
          />
        </div>
      </template>
    </UModal>
  </section>
</template>

<script setup>
/**
 * A run in progress: how far, how long, and how each finished document was
 * graded, live. The bar is drawn in the grades' own colours, so a run that is
 * going wrong looks wrong before anyone reads a number.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import DocThumb from '~/components/studio/DocThumb.vue'
import GradeBadge from '~/components/studio/GradeBadge.vue'
import GradeCountList from '~/components/studio/run/GradeCountList.vue'
import { estimateRemaining, etaParts, runProgress } from '~/lib/studio/run'
import { count as formatNumberLocal } from '~/lib/studio/format'
import { readableServerMessage } from '~/lib/server-message'
import { useReturnFocus } from '~/composables/studio/useReturnFocus'

const props = defineProps({
  counts: { type: Object, required: true },
  recent: { type: Array, default: () => [] },
  startedAt: { type: String, default: null },
  etaSeconds: { type: Number, default: null },
  notifyEmail: { type: Boolean, default: false },
  canCancel: { type: Boolean, default: true },
  /** `() => Promise` */
  onCancel: { type: Function, required: true },
  /** Beside the library map: no frame, no list of the latest forms (the map shows them). */
  docked: { type: Boolean, default: false },
})

const emit = defineEmits(['focus-grade'])

const { t, locale } = useI18n()
const { direction } = useAppDirection()
const alert = useAlert()

const percent = computed(() => runProgress(props.counts))

const segments = computed(() => {
  const done = Math.max(1, props.counts.done)
  return [
    { key: 'green', value: props.counts.green / done, class: 'bg-emerald-500' },
    { key: 'unchanged', value: props.counts.unchanged / done, class: 'bg-ink-300' },
    { key: 'yellow', value: props.counts.yellow / done, class: 'bg-amber-400' },
    { key: 'red', value: props.counts.red / done, class: 'bg-red-500' },
  ].filter(segment => segment.value > 0)
})

// A grade takes its colour only once it has documents: an empty red tile at
// the start of a healthy run reads as a failure that has not happened.
const grades = [
  { key: 'green', icon: 'i-heroicons-check-badge-solid', box: 'border-emerald-200 bg-emerald-50/70', text: 'text-emerald-800', iconTone: 'text-emerald-600' },
  { key: 'yellow', icon: 'i-heroicons-eye-solid', box: 'border-amber-200 bg-amber-50/70', text: 'text-amber-900', iconTone: 'text-amber-600' },
  { key: 'red', icon: 'i-heroicons-x-circle-solid', box: 'border-red-200 bg-red-50/70', text: 'text-red-800', iconTone: 'text-red-600' },
  { key: 'unchanged', icon: 'i-heroicons-minus-circle', box: 'border-ink-200 bg-ink-50/70', text: 'text-ink-700', iconTone: 'text-ink-400' },
]

// Re-evaluated every few seconds so the estimate moves even between polls.
const now = ref(Date.now())
let clock = null
if (import.meta.client) {
  clock = setInterval(() => { now.value = Date.now() }, 5000)
}
onBeforeUnmount(() => clearInterval(clock))

const etaLabel = computed(() => {
  const seconds = estimateRemaining({
    total: props.counts.total,
    done: props.counts.done,
    startedAt: props.startedAt,
    serverEta: props.etaSeconds,
    now: now.value,
  })
  const parts = etaParts(seconds)
  if (!parts) return t('studio.progress.eta.estimating')
  if (parts.unit === 'under_minute') return t('studio.progress.eta.under_minute')
  if (parts.unit === 'minutes') return t('studio.progress.eta.minutes', { count: parts.minutes }, parts.minutes)
  if (!parts.minutes) return t('studio.progress.eta.hours_only', { hours: parts.hours })
  return t('studio.progress.eta.hours', { hours: parts.hours, minutes: parts.minutes })
})

// Announced in steps of a tenth, not on every poll.
const announcement = ref('')
watch(percent, (value, previous) => {
  if (Math.floor(value / 10) !== Math.floor((previous ?? 0) / 10)) {
    announcement.value = t('studio.progress.live_announcement', { done: props.counts.done, total: props.counts.total })
  }
})

const confirmOpen = ref(false)
const returnFocusConfirmOpen = useReturnFocus(() => confirmOpen.value)
const cancelling = ref(false)

function cancel() {
  cancelling.value = true
  props.onCancel()
    .then(() => {
      confirmOpen.value = false
    })
    .catch((cause) => {
      alert.error(readableServerMessage(cause, { locale: locale.value }) || t('studio.progress.cancel_error'))
    })
    .finally(() => {
      cancelling.value = false
    })
}

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}
</script>
