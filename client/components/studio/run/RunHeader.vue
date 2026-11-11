<template>
  <header class="mb-6 flex flex-col gap-2.5">
    <div class="flex items-start gap-3">
      <UIcon name="i-heroicons-chat-bubble-bottom-center-text" class="mt-1 h-6 w-6 shrink-0 text-ink-300" aria-hidden="true" />
      <h1 class="min-w-0 whitespace-pre-line font-semibold leading-snug text-ink-900" :class="long ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'" dir="auto">
        <span class="sr-only">{{ t('studio.plan.instruction') }}: </span>{{ requestText(instruction) }}
      </h1>
    </div>
    <div class="flex flex-wrap items-center gap-2 ps-9">
      <UBadge :color="statusColor" variant="subtle" size="md" class="gap-1 font-medium" :class="statusColor === 'primary' ? 'text-brand-700' : ''" :icon="statusIcon">
        {{ t(`studio.runs.status.${status}`) }}
      </UBadge>
      <span class="text-xs text-ink-500">
        <template v-if="documentCount">{{ t('studio.plan.scope', { count: formatCount(documentCount) }, documentCount) }}</template>
        <template v-if="createdBy"> · {{ t('studio.runs.by', { name: createdBy }) }}</template>
        <template v-if="createdAt"> · <time :datetime="createdAt">{{ when }}</time></template>
      </span>
    </div>
  </header>
</template>

<script setup>
/**
 * The request in the person's own words, as the page's title: everything
 * below is the studio's answer to it.
 */
import { computed } from 'vue'
import { count as formatNumberLocal, dateTime, requestText } from '~/lib/studio/format'

const props = defineProps({
  instruction: { type: String, default: '' },
  status: { type: String, default: 'planning' },
  documentCount: { type: Number, default: 0 },
  createdBy: { type: String, default: null },
  createdAt: { type: String, default: null },
})

const { t, locale } = useI18n()

const statusColor = computed(() => ({
  planning: 'neutral',
  planned: 'primary',
  previewing: 'primary',
  ready: 'primary',
  running: 'primary',
  completed: 'success',
  completed_with_issues: 'warning',
  failed: 'error',
  cancelled: 'neutral',
  rolled_back: 'neutral',
}[props.status] ?? 'neutral'))

const statusIcon = computed(() => ({
  planning: 'i-heroicons-sparkles',
  planned: 'i-heroicons-clipboard-document-check',
  previewing: 'i-heroicons-eye',
  ready: 'i-heroicons-clipboard-document-check',
  running: 'i-heroicons-arrow-path',
  completed: 'i-heroicons-check-badge',
  completed_with_issues: 'i-heroicons-exclamation-triangle',
  failed: 'i-heroicons-x-circle',
  cancelled: 'i-heroicons-pause-circle',
  rolled_back: 'i-heroicons-arrow-uturn-left',
}[props.status] ?? 'i-heroicons-document-text'))

const when = computed(() => dateTime(props.createdAt, locale.value))
const long = computed(() => props.instruction.length > 70 || props.instruction.includes('\n'))

function formatCount(value) {
  return formatNumberLocal(value, locale.value)
}
</script>
