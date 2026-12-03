<template>
  <details class="border-t border-neutral-200 pt-4 dark:border-neutral-800">
    <summary class="cursor-pointer rounded text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
      {{ t('admin.backoffice.creator_activation.audit_title') }}
    </summary>
    <p class="mt-3 text-xs leading-6 text-neutral-600 dark:text-neutral-400">
      {{ t('admin.backoffice.creator_activation.audit_note') }}
    </p>
    <dl class="mt-2 grid gap-x-6 sm:grid-cols-2">
      <div
        v-for="(value, key) in coverage"
        :key="key"
        class="flex items-baseline justify-between gap-4 border-b border-neutral-100 py-2 text-xs dark:border-neutral-800"
      >
        <dt class="text-neutral-600 dark:text-neutral-400">
          {{ t(`admin.backoffice.creator_activation.audit_${key}`) }}
        </dt>
        <dd class="shrink-0 tabular-nums">
          {{ auditValue(value, key) }}
        </dd>
      </div>
    </dl>
  </details>
</template>

<script setup>
const props = defineProps({
  coverage: { type: Object, required: true },
  locale: { type: String, default: 'he' },
})
const { t } = useI18n()

function auditValue(value, key) {
  if (value === null && key.endsWith('retention_days')) return t('admin.backoffice.creator_activation.retention_unlimited')
  if (value === null || value === 'unknown') return t('admin.backoffice.creator_activation.unknown')
  if (typeof value === 'boolean') return t(`admin.backoffice.creator_activation.${value ? 'enabled' : 'disabled'}`)
  if (key.endsWith('retention_days')) return t('admin.backoffice.creator_activation.days', { count: new Intl.NumberFormat(props.locale).format(value) })
  return new Intl.NumberFormat(props.locale, { style: 'percent', maximumFractionDigits: 2 }).format(value)
}
</script>
