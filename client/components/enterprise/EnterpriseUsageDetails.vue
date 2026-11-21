<template>
  <div
    class="space-y-4"
    data-testid="enterprise-usage-details"
  >
    <p
      v-if="usage.customer?.name"
      class="text-sm leading-6 text-neutral-600 dark:text-neutral-300"
    >
      {{ t('enterprise.usage.intro', { customer: usage.customer.name }) }}
    </p>

    <EnterpriseUsageMeter
      v-if="usage.ai"
      :meter="usage.ai"
      :label="t('enterprise.usage.ai_label')"
      metric="ai_units"
      test-id="enterprise-usage-ai"
    />
    <EnterpriseUsageMeter
      v-if="usage.messages"
      :meter="usage.messages"
      :label="t('enterprise.usage.messages_label')"
      metric="messages"
      test-id="enterprise-usage-messages"
    />

    <p
      v-if="usage.contract"
      class="text-xs text-neutral-500 dark:text-neutral-400"
    >
      {{ t('enterprise.usage.period', { start: contractDay(usage.contract.period_start, locale), end: contractLastDay(usage.contract.period_end, locale) }) }}
      <span aria-hidden="true">·</span>
      {{ t('enterprise.usage.term_end', { date: contractLastDay(usage.contract.ends_at, locale) }) }}
    </p>

    <div v-if="showWeights && aiWeights.length">
      <h3 class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
        {{ t('enterprise.usage.weights_title') }}
      </h3>
      <ul class="mt-2 divide-y divide-neutral-100 text-sm dark:divide-neutral-800">
        <li
          v-for="row in aiWeights"
          :key="row.operation"
          class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1.5"
        >
          <span class="min-w-0 text-neutral-700 dark:text-neutral-300">{{ row.label }}</span>
          <span class="max-w-full shrink-0 tabular-nums text-neutral-900 dark:text-neutral-100">
            <template v-if="row.included_pages !== undefined">
              {{ t('enterprise.usage.weights_document', { units: fmt(row.units), extra: fmt(row.extra_page_units), pages: fmt(row.included_pages) }) }}
            </template>
            <template v-else>
              {{ t('enterprise.usage.weights_units', { units: fmt(row.units) }, Number(row.units) || 0) }}
            </template>
          </span>
        </li>
      </ul>
      <p class="mt-2 text-xs leading-5 text-neutral-500 dark:text-neutral-400">
        {{ t('enterprise.usage.weights_free') }}
      </p>
      <DocumentConversionNote
        class="mt-3"
        :limits="usage.document_conversion"
        studio
      />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import EnterpriseUsageMeter from '~/components/enterprise/EnterpriseUsageMeter.vue'
import DocumentConversionNote from '~/components/pages/forms/create/DocumentConversionNote.vue'
import { contractDay, contractLastDay, number } from '~/lib/backoffice/enterprise.js'

/**
 * An organisation's pooled meters, the contract year they count and how AI
 * requests are weighted. Shared by the studio's popover and the workspace's
 * "שימוש ומכסות" tab, so both say the same thing.
 */
const props = defineProps({
  usage: {
    type: Object,
    required: true,
  },
  showWeights: {
    type: Boolean,
    default: true,
  },
})

const { t, locale } = useI18n()

// An operation a contract prices at zero is free, which the line under the
// table already says; a row reading "0 יחידות" would only look like a bug.
const aiWeights = computed(() => (Array.isArray(props.usage?.weights) ? props.usage.weights : [])
  .filter(row => Number(row?.units) > 0))

function fmt(value) {
  return number(value, locale.value)
}
</script>
