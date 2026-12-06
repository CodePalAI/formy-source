<template>
  <div class="space-y-4">
    <!-- Pension: the hire's choice and the deadline. -->
    <dl v-if="kind === 'pension'" class="divide-y divide-ink-100 border-y border-ink-100 text-sm">
      <div class="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 py-2">
        <dt class="text-ink-500">{{ t('employees.file.pension_mode') }}</dt>
        <dd class="font-medium text-ink-900">{{ pensionMode }}</dd>
      </div>
      <div v-if="data.fund_name" class="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 py-2">
        <dt class="text-ink-500">{{ t('employees.file.pension_fund') }}</dt>
        <dd class="font-medium text-ink-900">{{ data.fund_name }}</dd>
      </div>
      <div v-if="item.pension?.due_date" class="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 py-2">
        <dt class="text-ink-500">{{ t('employees.file.pension_due') }}</dt>
        <dd class="font-medium tabular-nums text-ink-900">
          {{ formatDate(item.pension.due_date, locale) }}
          <span v-if="item.pension.days_left != null" class="ms-1 text-xs font-normal" :class="item.pension.days_left < 0 ? 'text-[var(--color-state-danger)]' : 'text-ink-500'">
            ({{ daysLeftText }})
          </span>
        </dd>
      </div>
    </dl>

    <!-- A fill item: the answers as the hire gave them. -->
    <dl v-if="answerRows.length" class="divide-y divide-ink-100 border-y border-ink-100 text-sm" data-testid="employees-answers">
      <div v-for="row in answerRows" :key="row.id" class="grid gap-1 py-2 sm:grid-cols-[minmax(8rem,14rem)_minmax(0,1fr)] sm:gap-3">
        <dt class="text-ink-500">{{ row.label }}</dt>
        <dd class="min-w-0 break-words text-ink-900">
          <div v-if="row.table" class="overflow-x-auto">
            <table class="w-full min-w-[16rem] text-xs">
              <thead>
                <tr class="text-ink-500">
                  <th v-for="column in row.table.columns" :key="column.id" scope="col" class="px-2 py-1 text-start font-medium">{{ column.label }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-ink-100">
                <tr v-for="(entry, i) in row.table.rows" :key="i">
                  <td v-for="column in row.table.columns" :key="column.id" class="px-2 py-1">{{ display(entry[column.id], column.type) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <bdi v-else-if="row.ltr" dir="ltr" class="tabular-nums">{{ row.value }}</bdi>
          <span v-else class="whitespace-pre-line">{{ row.value }}</span>
        </dd>
      </div>
    </dl>

    <!-- Signing: never a certified e-signature, so we say exactly what happened. -->
    <div v-if="item.signed || item.confirmed_at || signatureUrl" class="flex flex-wrap items-center gap-3 text-sm text-ink-700">
      <UIcon name="i-heroicons-pencil-square" class="h-4 w-4 text-ink-400" aria-hidden="true" />
      <span v-if="item.confirmed_at && !item.signed">{{ t('employees.file.confirmed_at', { date: formatDateTime(item.confirmed_at, locale) }) }}</span>
      <span v-else>{{ t('employees.file.signed') }}</span>
      <img
        v-if="signatureUrl"
        :src="signatureUrl"
        :alt="t('employees.file.signature_alt')"
        class="h-12 max-w-[12rem] object-contain"
      >
    </div>
  </div>
</template>

<script setup>
/**
 * What the hire answered on a digital sub-form, labelled by the document
 * type's own fields (a repeater as a small table), plus the pension choice and
 * how the item was signed.
 */
import { computed } from 'vue'
import { formatDate, formatDateTime } from '~/lib/employees/format'

const SKIP = new Set(['signature', 'signature_url', 'signature_path', 'pension_mode', 'mode', 'fund_name', 'confirmed'])

const props = defineProps({
  item: { type: Object, required: true },
  fields: { type: Array, default: () => [] },
})

const { t, te, locale } = useI18n()

const kind = computed(() => props.item.document_type?.kind ?? props.item.station?.kind)
const data = computed(() => props.item.data ?? {})
const signatureUrl = computed(() => props.item.signature_url || data.value.signature_url || null)

const pensionMode = computed(() => {
  const mode = data.value.mode ?? data.value.pension_mode
  return mode && te(`employees.file.pension_modes.${mode}`) ? t(`employees.file.pension_modes.${mode}`) : t('employees.file.pension_modes.none')
})

const daysLeftText = computed(() => {
  const days = Number(props.item.pension?.days_left ?? 0)
  return days < 0
    ? t('employees.console.reason.pension_overdue', { count: -days }, -days)
    : t('employees.console.reason.pension_due', { count: days }, days)
})

function display(value, type) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? t('employees.file.yes') : t('employees.file.no')
  if (Array.isArray(value)) return value.join(', ')
  if (type === 'date' || /^\d{4}-\d{2}-\d{2}$/.test(String(value))) return formatDate(value, locale.value) || String(value)
  return String(value)
}

const answerRows = computed(() => {
  if (kind.value === 'pension') return []
  const answers = data.value
  const byId = new Map((props.fields ?? []).map((field) => [String(field.id), field]))
  const ordered = [
    ...(props.fields ?? []).filter((field) => field.type !== 'nf-text' && Object.hasOwn(answers, field.id)),
    ...Object.keys(answers).filter((key) => !byId.has(key) && !SKIP.has(key)).map((key) => ({ id: key, name: key.replace(/_/g, ' '), type: 'text' })),
  ]
  return ordered.map((field) => {
    const value = answers[field.id]
    if (field.type === 'repeater' && Array.isArray(value)) {
      const columns = (field.repeater?.fields ?? []).map((child) => ({ id: child.id, label: child.name, type: child.type }))
      return { id: field.id, label: field.name, table: { columns, rows: value } }
    }
    const text = field.type === 'checkbox' ? display(Boolean(value)) : display(value, field.type)
    return {
      id: field.id,
      label: field.name,
      value: text,
      ltr: ['phone_number', 'email', 'number'].includes(field.type),
    }
  })
})
</script>
