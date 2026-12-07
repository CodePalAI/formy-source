<template>
  <section class="space-y-2" :data-testid="testId">
    <h3 class="text-sm font-semibold">{{ t('admin.backoffice.email_workbench.reviewed_rules') }}</h3>
    <p v-if="!clauses" class="text-sm text-amber-800 dark:text-amber-300">{{ t('admin.backoffice.email_workbench.rules_unavailable') }}</p>
    <p v-else-if="!clauses.length" class="text-sm font-medium text-amber-800 dark:text-amber-300">{{ t('admin.backoffice.email_segments.filter_empty') }}</p>
    <template v-else>
      <p class="text-xs text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.all_conditions', { count: clauses.length }) }}</p>
      <ul class="space-y-1 text-sm text-neutral-800 dark:text-neutral-200">
        <li v-for="(clause, index) in clauses" :key="index"><bdi>{{ describe(clause) }}</bdi></li>
      </ul>
    </template>
    <details v-if="filter" class="text-xs text-neutral-600 dark:text-neutral-400">
      <summary class="min-h-11 cursor-pointer py-3 underline-offset-4 hover:underline">{{ t('admin.backoffice.email_workbench.rule_definition') }}</summary>
      <pre class="max-h-48 overflow-auto rounded-md bg-neutral-50 p-3 font-mono text-xs dark:bg-neutral-950" dir="ltr">{{ JSON.stringify(filter, null, 2) }}</pre>
    </details>
  </section>
</template>

<script setup>
import { emailFilterLabel } from '~/lib/backoffice/emails.js'
import { translateEnum } from '~/lib/backoffice/labels.js'

const props = defineProps({
  filter: { type: Object, default: null },
  filters: { type: Array, default: () => [] },
  testId: { type: String, default: 'email-audience-rules' },
})
const { t } = useI18n()
const clauses = computed(() => {
  const value = props.filter?.all
  return Array.isArray(value) && value.every(clause => clause && typeof clause.key === 'string' && clause.key.trim() && 'value' in clause) ? value : null
})
const catalogue = computed(() => Object.fromEntries((clauses.value || []).map(clause => {
  const spec = props.filters.find(item => item.key === clause.key)
  return [clause.key, { ...spec, label: t(`admin.backoffice.email_broadcasts.audience_fields.${clause.key}`, spec?.label || clause.key) }]
})))
function describe(clause) {
  const prefix = {
    plan: 'admin.backoffice.users.plan_',
    subscription_status: 'admin.backoffice.lookup.sub_status_',
    billing_source: 'admin.backoffice.billing.source_',
  }[clause.key] || null
  const value = prefix && Array.isArray(clause.value)
    ? clause.value.map(value => clause.key === 'subscription_status' && value === 'none'
      ? t('admin.backoffice.email_broadcasts.audience_no_subscription') : translateEnum(t, prefix, value))
    : clause.value
  return emailFilterLabel({ ...clause, value }, catalogue.value, t)
}
</script>
