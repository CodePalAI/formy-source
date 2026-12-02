<template>
  <div :data-testid="`${testidPrefix}-filter-builder`">
    <p v-if="clauses.length" class="mb-3 text-xs font-medium text-neutral-600 dark:text-neutral-400">
      {{ t('admin.backoffice.email_workbench.all_conditions', { count: clauses.length }) }}
    </p>
    <div
      v-if="!clauses.length"
      class="mb-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300"
      :data-testid="`${testidPrefix}-filter-empty`"
    >
      {{ emptyLabel || t('admin.backoffice.email_broadcasts.filter_empty') }}
    </div>

    <div
      v-for="(clause, index) in clauses"
      :key="clause.uid"
      class="mb-4 flex min-w-0 flex-wrap items-end gap-3 border-b border-neutral-200 pb-4 dark:border-neutral-800"
      :data-testid="`${testidPrefix}-clause-${index}`"
    >
      <UFormField
        class="w-full min-w-0 sm:w-56 sm:shrink-0"
        :label="t('admin.backoffice.email_broadcasts.clause_field')"
      >
        <USelectMenu
          :model-value="clause.key"
          class="w-full"
          :items="filterItems"
          value-key="value"
          :disabled="disabled"
          :aria-label="t('admin.backoffice.email_broadcasts.clause_field')"
          :data-testid="`${testidPrefix}-clause-field-${index}`"
          @update:model-value="resetClause(clause, $event)"
        />
      </UFormField>

      <!--
        The input is chosen by the catalogue's declared type, so an audience
        dimension added on the server renders here without a matching change
        in this file.
      -->
      <template v-if="specFor(clause.key)?.type === 'select_multiple'">
        <UFormField
          class="min-w-0 flex-1 basis-48"
          :label="t('admin.backoffice.email_broadcasts.clause_value')"
        >
          <USelectMenu
            v-model="clause.value"
            class="w-full"
            multiple
            value-key="value"
            :items="valueItems(clause.key)"
            :disabled="disabled"
            :aria-label="t('admin.backoffice.email_broadcasts.clause_value')"
            :data-testid="`${testidPrefix}-clause-value-${index}`"
          />
        </UFormField>
      </template>

      <template v-else-if="specFor(clause.key)?.type === 'range'">
        <UFormField
          class="min-w-0 flex-1 basis-24"
          :label="rangeLabel(clause.key, 'min')"
        >
          <UInput
            v-model.number="clause.value.min"
            class="w-full"
            type="number"
            dir="ltr"
            :disabled="disabled"
          />
        </UFormField>
        <UFormField
          class="min-w-0 flex-1 basis-24"
          :label="rangeLabel(clause.key, 'max')"
        >
          <UInput
            v-model.number="clause.value.max"
            class="w-full"
            type="number"
            dir="ltr"
            :disabled="disabled"
          />
        </UFormField>
      </template>

      <template v-else-if="specFor(clause.key)?.type === 'boolean'">
        <UFormField
          class="min-w-0 flex-1 basis-40"
          :label="t('admin.backoffice.email_broadcasts.clause_value')"
        >
          <USelect
            :model-value="emailAudienceBooleanValue(clause.value)"
            class="w-full"
            :items="booleanItems"
            :disabled="disabled"
            :data-testid="`${testidPrefix}-clause-value-${index}`"
            @update:model-value="clause.value = $event"
          />
        </UFormField>
      </template>

      <template v-else-if="specFor(clause.key)?.type === 'ids'">
        <UFormField
          class="min-w-0 flex-1 basis-48"
          :label="t('admin.backoffice.email_broadcasts.clause_ids')"
          :help="t('admin.backoffice.email_broadcasts.clause_ids_help')"
        >
          <UInput
            v-model="clause.raw"
            class="w-full"
            dir="ltr"
            :disabled="disabled"
          />
        </UFormField>
      </template>

      <p v-else-if="filters.length" class="min-w-0 flex-1 text-sm text-red-700 dark:text-red-300" role="alert">
        {{ t('admin.backoffice.email_workbench.condition_unavailable') }}
      </p>

      <UButton
        v-if="!disabled"
        size="sm"
        class="min-h-11 min-w-11 justify-center"
        color="error"
        variant="ghost"
        icon="i-heroicons-trash"
        :aria-label="t('admin.backoffice.email_broadcasts.clause_remove')"
        @click="removeClause(index)"
      />
    </div>

    <UButton
      v-if="!disabled"
      size="sm"
      class="min-h-11"
      color="neutral"
      variant="outline"
      icon="i-heroicons-plus"
      :disabled="!filters.length"
      :data-testid="`${testidPrefix}-add-clause`"
      @click="addClause"
    >
      {{ t('admin.backoffice.email_broadcasts.add_clause') }}
    </UButton>
  </div>
</template>

<script setup>
/**
 * The audience clause editor, shared by broadcasts and saved segments.
 *
 * It exists as a component because both screens ask the same question — "who
 * is this going to" — and a copy of this logic in each would drift the moment
 * the server grows a new filter type. Everything it knows about the available
 * dimensions comes from the `filters` catalogue, so a new dimension on the
 * server renders here with no change on this side.
 *
 * The editable clause shape is not the wire shape: `ids` keeps a `raw` string
 * alongside the parsed array because a half-typed list is not yet a list of
 * numbers, and re-parsing on every keystroke deletes the digit somebody is in
 * the middle of typing. `toFilter()` is what converts one to the other.
 */
import { computed, ref, watch } from 'vue'
import { translateEnum } from '~/lib/backoffice/labels.js'
import {
  editableClauseValue,
  editableClausesToFilter,
  emailAudienceBooleanValue,
  toEditableClause,
} from '~/lib/backoffice/emails.js'

const props = defineProps({
  // The wire shape: `{ all: [{ key, value }] }`. `null` is an empty audience.
  modelValue: { type: Object, default: null },
  // The server's catalogue of audience dimensions.
  filters: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  testidPrefix: { type: String, default: 'broadcast' },
  emptyLabel: { type: String, default: '' },
})

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()

let uid = 0
const clauses = ref([])

const specFor = (key) => props.filters?.find((filter) => filter.key === key)
const initialClauseValue = (key) => specFor(key)?.type === 'boolean' ? true : null

const toEditable = (clause) => toEditableClause(clause, props.filters, ++uid)

const clauseValue = (clause) => editableClauseValue(clause, props.filters)

const toFilter = () => editableClausesToFilter(clauses.value, props.filters)

// Rehydrate only when the incoming filter differs from what we would emit.
// Without the comparison, the parent echoing our own emit back would rebuild
// every row with a fresh `uid` and blur the field being typed in.
watch(
  [() => props.modelValue, () => props.filters],
  () => {
    const incoming = props.modelValue?.all || []
    if (JSON.stringify(toFilter().all) === JSON.stringify(incoming)) return

    clauses.value = incoming.map(toEditable)
  },
  { immediate: true, deep: true },
)

watch(
  clauses,
  () => {
    emit('update:modelValue', toFilter())
  },
  { deep: true },
)

// The catalogue is fetched, so it can arrive after the value. Rows hydrated
// before it holds the wire value verbatim, which is wrong for the types that
// keep a separate editing representation: an `ids` clause would show an empty
// text field and emit an empty list on the next keystroke, quietly dropping
// the workspaces the campaign was aimed at. Re-derive them once the types are
// known, keeping `uid` so nothing re-renders out from under the cursor.
watch(
  () => (props.filters || []).map((filter) => `${filter.key}:${filter.type}`).join('|'),
  () => {
    clauses.value = clauses.value.map((clause) => ({
      ...toEditable({ key: clause.key, value: clauseValue(clause) }),
      uid: clause.uid,
    }))
  },
)

const filterItems = computed(() =>
  (props.filters || []).map((filter) => ({
    label: t(`admin.backoffice.email_broadcasts.audience_fields.${filter.key}`, filter.label),
    value: filter.key,
  })),
)

function valueItems(key) {
  const prefix = {
    plan: 'admin.backoffice.users.plan_',
    subscription_status: 'admin.backoffice.lookup.sub_status_',
    billing_source: 'admin.backoffice.billing.source_',
  }[key] || null

  return (specFor(key)?.options || []).map((value) => ({
    label: key === 'subscription_status' && value === 'none'
      ? t('admin.backoffice.email_broadcasts.audience_no_subscription')
      : prefix ? translateEnum(t, prefix, value) : value,
    value,
  }))
}

const booleanItems = computed(() => [
  { label: t('admin.backoffice.email_broadcasts.boolean_yes'), value: true },
  { label: t('admin.backoffice.email_broadcasts.boolean_no'), value: false },
])

const rangeLabel = (key, bound) =>
  t(`admin.backoffice.email_broadcasts.range_${bound}`, {
    unit: specFor(key)?.unit ? t(`admin.backoffice.email_broadcasts.unit.${specFor(key).unit}`) : '',
  }).trim()

const addClause = () => {
  const first = props.filters?.[0]
  clauses.value.push(toEditable({ key: first?.key || '', value: initialClauseValue(first?.key) }))
}

const removeClause = (index) => {
  clauses.value.splice(index, 1)
}

// Changing the field changes what the value means, so the old one is dropped
// rather than reinterpreted — a `range` value on a `boolean` filter would
// otherwise be sent and rejected.
const resetClause = (clause, key) => {
  if (clause.key === key) return
  Object.assign(clause, toEditableClause({ key, value: initialClauseValue(key) }, props.filters, clause.uid))
}

defineExpose({ toFilter })
</script>
