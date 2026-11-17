<template>
  <span v-if="status === 'inspecting'" class="inline-flex items-center gap-1.5 text-xs font-medium text-ink-500">
    <UIcon name="i-heroicons-arrow-path" class="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
    {{ t('studio.table.inspecting') }}
  </span>

  <span v-else-if="status === 'failed'" class="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
    <UIcon name="i-heroicons-exclamation-circle" class="h-3.5 w-3.5" aria-hidden="true" />
    {{ t('studio.table.inspect_failed') }}
  </span>

  <ul v-else class="flex flex-wrap items-center gap-1" :aria-label="t('studio.table.health')">
    <li v-for="issue in shown" :key="issue.key">
      <UTooltip :text="t(`studio.health.items.${issue.key}.hint`)" :content="{ side: 'top' }">
        <span class="inline-flex items-center gap-1 rounded-md bg-ink-50 px-1.5 py-0.5 text-xs font-medium text-ink-700 ring-1 ring-inset ring-ink-200/80">
          <UIcon :name="HEALTH_ICONS[issue.key]" class="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
          <span class="whitespace-nowrap">{{ issueLabel(issue) }}</span>
        </span>
      </UTooltip>
    </li>

    <li v-if="hidden.length">
      <UTooltip :text="hidden.map(issueLabel).join(' · ')" :content="{ side: 'top' }">
        <span class="inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums text-ink-500 ring-1 ring-inset ring-ink-200/80">
          <span aria-hidden="true">+{{ hidden.length }}</span>
          <span class="sr-only">{{ hidden.map(issueLabel).join(', ') }}</span>
        </span>
      </UTooltip>
    </li>

    <li v-if="!issues.length" class="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
      <UIcon name="i-heroicons-check-circle" class="h-3.5 w-3.5" aria-hidden="true" />
      {{ t('studio.table.up_to_date') }}
    </li>

    <li v-if="accessible && showAccessible" class="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
      <UIcon name="i-lucide-accessibility" class="h-3.5 w-3.5" aria-hidden="true" />
      {{ t('studio.health.accessible_badge') }}
    </li>
  </ul>
</template>

<script setup>
/**
 * What is out of date in one document, as quiet labelled chips.
 *
 * Neutral chips with an amber mark rather than amber chips: a row usually has
 * two or three of these, and a table of five hundred amber rows reads as an
 * alarm instead of a to-do list. The accessible-PDF mark is the one positive
 * fact and is set apart by colour and by having no chip.
 */
import { computed } from 'vue'
import { HEALTH_ICONS, documentIssues, isTaggedPdf } from '~/lib/studio/health'

const props = defineProps({
  document: { type: Object, required: true },
  max: { type: Number, default: 2 },
  showAccessible: { type: Boolean, default: true },
})

const { t } = useI18n()

const status = computed(() => props.document?.status ?? 'ready')
const issues = computed(() => documentIssues(props.document))
const shown = computed(() => issues.value.slice(0, props.max))
const hidden = computed(() => issues.value.slice(props.max))
const accessible = computed(() => isTaggedPdf(props.document))

function issueLabel(issue) {
  return t(`studio.health.items.${issue.key}.badge`)
}
</script>
