<template>
  <div
    v-if="usage && ai"
    class="inline-flex min-w-0"
  >
    <UPopover :content="{ align: 'end', side: 'bottom' }">
      <button
        type="button"
        class="inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
        :class="toneClass"
        :aria-label="ariaLabel"
        data-testid="enterprise-usage-chip"
      >
        <UIcon
          :name="ai.paused ? 'i-heroicons-pause-circle' : 'i-heroicons-sparkles'"
          class="h-3.5 w-3.5 shrink-0"
          aria-hidden="true"
        />
        <span
          class="truncate tabular-nums"
          aria-hidden="true"
        >
          <template v-if="ai.paused">{{ t('enterprise.chip.paused') }}</template>
          <template v-else-if="limited">
            <span class="hidden sm:inline">{{ t('enterprise.chip.ai_label') }}: </span>{{ t('enterprise.meter.used_of', { used: fmt(ai.used), limit: fmt(ai.limit) }) }}
            <span class="hidden md:inline">
              · {{ t('enterprise.meter.remaining', { remaining: fmt(ai.remaining) }) }}
              · {{ t('enterprise.meter.until', { date: until }) }}
            </span>
          </template>
          <template v-else>{{ t('enterprise.meter.used_unlimited', { used: fmt(ai.used) }) }}</template>
        </span>
      </button>

      <template #content>
        <div class="max-h-[calc(100dvh-6rem)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain p-4">
          <p class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {{ t('enterprise.usage.title') }}
          </p>
          <EnterpriseUsageDetails
            class="mt-3"
            :usage="usage"
          />
          <UButton
            class="mt-3 -ms-2"
            size="xs"
            variant="link"
            color="primary"
            :label="t('enterprise.usage.open_details')"
            data-testid="enterprise-usage-chip-details"
            @click="openDetails"
          />
        </div>
      </template>
    </UPopover>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import EnterpriseUsageDetails from '~/components/enterprise/EnterpriseUsageDetails.vue'
import { useEnterpriseUsage } from '~/composables/query/useEnterpriseUsage'
import { contractLastDay, number } from '~/lib/backoffice/enterprise.js'

/**
 * The organisation's AI pool at a glance — "בקשות AI: 1,234 מתוך 5,000 ·
 * נותרו 3,766 · עד …" — with the meters and how requests are counted one
 * click away. Renders nothing outside a workspace a contract covers.
 */
const props = defineProps({
  workspace: {
    type: Object,
    default: null,
  },
})

const { t, locale } = useI18n()
const usageQuery = useEnterpriseUsage(() => props.workspace)
const usage = computed(() => usageQuery.data.value ?? null)
// Only while the contract entitles: after it, AI is the owner's own plan's.
const ai = computed(() => (['active', 'grace'].includes(usage.value?.contract?.phase) ? usage.value?.ai ?? null : null))
const limited = computed(() => ai.value && ai.value.limit !== null && ai.value.limit !== undefined)
const until = computed(() => contractLastDay(ai.value?.period_end ?? usage.value?.contract?.period_end, locale.value))

const toneClass = computed(() => {
  switch (ai.value?.level) {
    case 'paused':
    case 'full':
      return 'bg-red-50 text-red-800 ring-red-200 hover:bg-red-100'
    case 'warn':
      return 'bg-amber-50 text-amber-900 ring-amber-200 hover:bg-amber-100'
    default:
      return 'bg-white text-ink-700 ring-ink-200 hover:bg-ink-50'
  }
})

const ariaLabel = computed(() => {
  if (!ai.value) return ''
  if (ai.value.paused) return t('enterprise.chip.paused_aria')
  if (!limited.value) return t('enterprise.meter.used_unlimited', { used: fmt(ai.value.used) })
  return t('enterprise.chip.aria', {
    used: fmt(ai.value.used),
    limit: fmt(ai.value.limit),
    remaining: fmt(ai.value.remaining),
    date: until.value,
  })
})

function fmt(value) {
  return number(value, locale.value)
}

function openDetails() {
  useAppModals().openWorkspaceSettings('enterprise-usage')
}
</script>
