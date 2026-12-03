<template>
  <section v-if="rows.length || warnings.length" class="space-y-3" :aria-labelledby="headingId">
    <h3 :id="headingId" class="flex items-center gap-1.5 text-sm font-semibold text-ink-900">
      <UIcon name="i-heroicons-sparkles" class="h-4 w-4 text-brand-500" aria-hidden="true" />
      {{ t('employees.file.extracted_title') }}
    </h3>

    <ul v-if="warnings.length" class="space-y-1.5">
      <li
        v-for="warning in warnings"
        :key="warning.key"
        class="flex items-start gap-2 rounded-lg bg-[var(--color-state-danger-surface)] px-3 py-2 text-sm text-[var(--color-state-danger)]"
        data-testid="employees-extracted-warning"
      >
        <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{{ warning.text }}</span>
      </li>
    </ul>

    <dl v-if="rows.length" class="divide-y divide-ink-100 rounded-xl border border-ink-200/80 bg-white">
      <div v-for="row in rows" :key="row.key" class="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 px-3 py-2 text-sm">
        <dt class="text-ink-500">{{ row.label }}</dt>
        <dd class="min-w-0 break-words font-medium text-ink-900">
          <bdi v-if="row.ltr" dir="ltr" class="tabular-nums">{{ row.value }}</bdi>
          <template v-else>{{ row.value }}</template>
        </dd>
      </div>
    </dl>
    <p class="text-xs text-ink-500">{{ t('employees.file.extracted_note') }}</p>
  </section>
</template>

<script setup>
/**
 * "מה Formy זיהה": what was read off this document's pages (the ID, the
 * name, bank details, the pension fund), beside the pages themselves so the
 * reviewer compares the two. Anything that disagrees with the case says so
 * in the danger tone.
 */
import { computed, useId } from 'vue'

const ORDER = ['id_number', 'full_name', 'bank', 'branch', 'account', 'fund', 'fund_name', 'expiry_date', 'issue_date', 'tax_year']
const LTR_KEYS = new Set(['id_number', 'branch', 'account', 'bank_number', 'policy_number'])
const KNOWN_WARNINGS = new Set(['id_mismatch', 'name_mismatch', 'unreadable', 'low_confidence', 'expired', 'missing_signature'])

const props = defineProps({
  pages: { type: Array, default: () => [] },
  caseIdNumber: { type: String, default: '' },
  caseName: { type: String, default: '' },
})

const { t, te } = useI18n()
const headingId = `emp-extracted-${useId()}`

const merged = computed(() => {
  const values = {}
  props.pages.forEach((page) => {
    Object.entries(page.extracted ?? {}).forEach(([key, value]) => {
      if (value === null || value === undefined || value === '' || values[key] !== undefined) return
      values[key] = value
    })
  })
  return values
})

const rows = computed(() => Object.entries(merged.value)
  .filter(([, value]) => typeof value !== 'object')
  .sort(([a], [b]) => {
    const ia = ORDER.indexOf(a)
    const ib = ORDER.indexOf(b)
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
  })
  .map(([key, value]) => ({
    key,
    label: te(`employees.file.extracted_field.${key}`) ? t(`employees.file.extracted_field.${key}`) : key.replace(/_/g, ' '),
    value: String(value),
    ltr: LTR_KEYS.has(key) || /^\d[\d\s-]*$/.test(String(value)),
  })))

const warnings = computed(() => {
  const codes = [...new Set(props.pages.flatMap((page) => page.warnings ?? []))]
  return codes.map((code) => {
    if (code === 'id_mismatch') {
      return {
        key: code,
        text: t('employees.file.warning.id_mismatch', { found: merged.value.id_number ?? '—', expected: props.caseIdNumber }),
      }
    }
    if (code === 'name_mismatch') {
      return { key: code, text: t('employees.file.warning.name_mismatch', { found: merged.value.full_name ?? '—', expected: props.caseName }) }
    }
    return { key: code, text: KNOWN_WARNINGS.has(code) ? t(`employees.file.warning.${code}`) : t('employees.file.warning.other') }
  })
})
</script>
