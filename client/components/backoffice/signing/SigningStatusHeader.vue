<template>
  <section
    aria-labelledby="signing-service-title"
    class="rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-950"
  >
    <div class="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
      <div class="min-w-0 max-w-prose">
        <h1
          id="signing-service-title"
          class="text-xl font-semibold text-neutral-950 dark:text-neutral-50"
        >
          {{ label('title') }}
        </h1>
        <p class="mt-1 text-sm leading-6 text-neutral-600 dark:text-neutral-400">
          {{ label('subtitle') }}
        </p>
      </div>
      <div class="flex items-center gap-3">
        <p
          v-if="refreshedAt && !loading"
          class="hidden text-xs text-neutral-500 sm:block"
        >
          {{ label('refreshed', { time: relative(refreshedAt, now) }) }}
        </p>
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-heroicons-arrow-path"
          :loading="refreshing"
          data-testid="signing-refresh"
          @click="$emit('refresh')"
        >
          {{ label('refresh') }}
        </UButton>
      </div>
    </div>

    <div
      v-if="loading"
      class="space-y-3 p-4 sm:p-5"
      :aria-label="label('loading')"
      role="status"
    >
      <USkeleton class="h-20 w-full rounded-lg" />
      <USkeleton class="h-16 w-full rounded-lg" />
    </div>

    <div
      v-else-if="status"
      class="space-y-4 p-4 sm:p-5"
    >
      <div
        class="flex items-start gap-3 rounded-lg border p-3 sm:p-4"
        :class="toneClasses.panel"
        role="status"
        data-testid="signing-verdict"
        :data-verdict="verdict"
      >
        <div
          class="flex size-10 shrink-0 items-center justify-center rounded-lg"
          :class="toneClasses.tile"
        >
          <UIcon
            :name="verdictIcon"
            class="size-5"
            aria-hidden="true"
          />
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-base font-semibold text-neutral-950 dark:text-neutral-50">
            {{ label(`verdict.${verdict}.title`) }}
          </p>
          <p class="mt-0.5 text-sm leading-6 text-neutral-700 dark:text-neutral-300">
            {{ verdictBody }}
          </p>
          <p
            v-if="metaLine.length"
            class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400"
          >
            <span
              v-for="item in metaLine"
              :key="item.key"
              :dir="item.ltr ? 'ltr' : undefined"
              :class="item.ltr ? 'font-mono tabular-nums' : ''"
              :title="item.title"
            >{{ item.text }}</span>
          </p>
        </div>
      </div>

      <dl class="grid grid-cols-2 overflow-hidden rounded-lg border border-neutral-200 bg-neutral-200 gap-px sm:grid-cols-3 lg:grid-cols-5 dark:border-neutral-800 dark:bg-neutral-800">
        <div
          v-for="fact in facts"
          :key="fact.key"
          class="bg-white px-3 py-2.5 last:col-span-2 lg:last:col-span-1 dark:bg-neutral-950"
          :data-testid="`signing-fact-${fact.key}`"
        >
          <dt class="text-xs text-neutral-500">
            {{ fact.label }}
          </dt>
          <dd
            class="mt-0.5 text-lg font-semibold"
            :class="[fact.tone === 'warning' ? 'text-amber-700 dark:text-amber-300' : 'text-neutral-950 dark:text-neutral-50', fact.phrase ? 'text-sm font-medium leading-7' : 'tabular-nums']"
            :title="fact.title"
          >
            <span :dir="fact.ltr ? 'ltr' : undefined">{{ fact.value }}</span>
          </dd>
        </div>
      </dl>

      <div>
        <h2 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {{ label('pipeline.title') }}
        </h2>
        <ol
          class="mt-2 flex flex-wrap items-center gap-1.5"
          data-testid="signing-pipeline"
        >
          <li
            v-for="(stage, index) in stages"
            :key="stage.key"
            class="flex items-center gap-1.5"
          >
            <span
              class="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
              :class="stage.count > 0
                ? (stage.key === 'outcome_unknown' ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200' : 'border-primary-200 bg-primary-50 text-primary-900 dark:border-primary-900 dark:bg-primary-950/40 dark:text-primary-200')
                : 'border-neutral-200 text-neutral-500 dark:border-neutral-800'"
            >
              {{ enumLabel('request_status', stage.key) }}
              <span class="font-semibold tabular-nums">{{ number(stage.count) }}</span>
            </span>
            <UIcon
              v-if="index < stages.length - 1"
              name="i-heroicons-chevron-left"
              class="size-3.5 text-neutral-300 ltr:rotate-180 dark:text-neutral-700"
              aria-hidden="true"
            />
          </li>
        </ol>
      </div>

      <details class="group rounded-lg border border-neutral-200 dark:border-neutral-800">
        <summary class="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-neutral-700 outline-none hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-primary-500 dark:text-neutral-300 dark:hover:bg-neutral-900">
          <UIcon
            name="i-heroicons-adjustments-horizontal"
            class="size-4 text-neutral-400"
            aria-hidden="true"
          />
          <span class="grow">{{ label('facts.details') }}</span>
          <UIcon
            name="i-heroicons-chevron-down"
            class="size-4 text-neutral-400 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <dl class="grid gap-x-6 gap-y-3 border-t border-neutral-200 px-3 py-3 text-sm sm:grid-cols-2 lg:grid-cols-3 dark:border-neutral-800">
          <div
            v-for="item in configuration"
            :key="item.key"
          >
            <dt class="text-xs text-neutral-500">
              {{ item.label }}
            </dt>
            <dd class="mt-0.5 break-words text-neutral-900 dark:text-neutral-100">
              <span
                :class="item.ltr ? 'font-mono text-xs' : ''"
                :dir="item.ltr ? 'ltr' : undefined"
              >{{ item.value }}</span>
            </dd>
          </div>
        </dl>
      </details>
    </div>

    <div
      v-else
      class="p-4 sm:p-5"
    >
      <slot name="error" />
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { failingChecks, inFlightCount, pipelineStages, serviceVerdict, verdictTone } from '~/lib/signing/admin-signing-service.js'

const props = defineProps({
  status: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  refreshing: { type: Boolean, default: false },
  refreshedAt: { type: [Number, String, Date], default: null },
  now: { type: Number, default: () => Date.now() },
})
defineEmits(['refresh'])

const { t, label, enumLabel, absolute, relative, number } = useSigningServiceFormat()

const verdict = computed(() => serviceVerdict(props.status))
const tone = computed(() => verdictTone(verdict.value))
const TONES = {
  success: { panel: 'border-green-200 bg-green-50/70 dark:border-green-900 dark:bg-green-950/30', tile: 'bg-green-100 text-green-800 dark:bg-green-900/60 dark:text-green-200' },
  warning: { panel: 'border-amber-200 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/30', tile: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200' },
  error: { panel: 'border-red-200 bg-red-50/80 dark:border-red-900 dark:bg-red-950/30', tile: 'bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-200' },
  neutral: { panel: 'border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-900', tile: 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300' },
}
const toneClasses = computed(() => TONES[tone.value] || TONES.neutral)
const verdictIcon = computed(() => ({
  healthy: 'i-heroicons-shield-check',
  running_with_issues: 'i-heroicons-exclamation-triangle',
  degraded: 'i-heroicons-exclamation-triangle',
  paused: 'i-heroicons-pause-circle',
  unreachable: 'i-heroicons-signal-slash',
  disabled: 'i-heroicons-no-symbol',
}[verdict.value] || 'i-heroicons-question-mark-circle'))

const verdictBody = computed(() => {
  if (verdict.value === 'running_with_issues') {
    const count = failingChecks(props.status).length
    return t('admin.signing_service.verdict.running_with_issues.body', { count }, count)
  }
  return label(`verdict.${verdict.value}.body`)
})

const metaLine = computed(() => {
  const plane = props.status?.plane || {}
  const items = []
  if (plane.changed_at) items.push({ key: 'since', text: label('verdict.since', { time: relative(plane.changed_at, props.now) }), title: absolute(plane.changed_at) })
  if (plane.reason_code) items.push({ key: 'reason', text: label('verdict.reason', { reason: enumLabel('pause_reason', plane.reason_code) }) })
  if (plane.epoch !== null && plane.epoch !== undefined) items.push({ key: 'epoch', text: `${label('facts.epoch')} ${plane.epoch}` })
  return items
})

const facts = computed(() => {
  const status = props.status || {}
  const attention = Number(status.attention_required || 0)
  const lastRoot = status.plane?.inventory?.last_root_date
  return [
    { key: 'completed', label: label('facts.completed_24h'), value: number(status.completed_24h ?? 0) },
    { key: 'attention', label: label('facts.attention'), value: number(attention), tone: attention > 0 ? 'warning' : null },
    { key: 'in_flight', label: label('facts.in_flight'), value: number(inFlightCount(status)) },
    status.oldest_pending_at
      ? { key: 'oldest', label: label('facts.oldest_pending'), value: relative(status.oldest_pending_at, props.now), title: absolute(status.oldest_pending_at), phrase: true }
      : { key: 'oldest', label: label('facts.oldest_pending'), value: label('facts.oldest_pending_none'), phrase: true },
    lastRoot
      ? { key: 'root', label: label('facts.last_root'), value: absolute(lastRoot, { withTime: false }) || lastRoot }
      : { key: 'root', label: label('facts.last_root'), value: label('facts.last_root_none'), phrase: true },
  ]
})

const stages = computed(() => pipelineStages(props.status))

const configuration = computed(() => {
  const status = props.status || {}
  const pilotIds = status.pilot?.workspace_ids || []
  const lease = status.lease
  let leaseText = label('facts.lease_none')
  if (lease?.expires_at) leaseText = label(lease.fresh ? 'facts.lease_fresh' : 'facts.lease_stale', { time: absolute(lease.expires_at) })
  return [
    { key: 'environment', label: label('facts.environment'), value: status.environment || label('unknown'), ltr: Boolean(status.environment) },
    { key: 'driver', label: label('facts.driver'), value: status.driver || label('unknown'), ltr: Boolean(status.driver) },
    { key: 'pilot', label: label('facts.pilot'), value: pilotIds.length ? pilotIds.join(', ') : label('facts.pilot_all'), ltr: pilotIds.length > 0 },
    { key: 'grants', label: label('facts.grants'), value: number(status.pilot?.grants ?? 0) },
    { key: 'lease', label: label('facts.lease'), value: leaseText },
  ]
})
</script>
