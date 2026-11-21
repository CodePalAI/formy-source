<template>
  <div class="fields">
    <template
      v-for="field in shown"
      :key="field.id"
    >
      <fieldset
        v-if="field.type === 'repeater'"
        :id="inputId(field.id)"
        class="repeater"
        :aria-describedby="repeaterDescribedBy(field)"
        tabindex="-1"
      >
        <legend class="repeater__legend">
          {{ field.name }}
          <span
            v-if="!field.required && !field.min_entries"
            class="repeater__optional"
          >{{ t('employees.fields.optional') }}</span>
        </legend>
        <p
          v-if="field.help"
          :id="`${inputId(field.id)}-help`"
          class="repeater__help"
        >
          {{ field.help }}
        </p>

        <div
          v-for="(row, rowIndex) in rowsOf(field)"
          :key="rowKeys(field)[rowIndex]"
          class="repeater__row"
        >
          <div class="repeater__row-head">
            <p
              :id="`${inputId(field.id)}-${rowIndex}-title`"
              class="repeater__row-title"
            >
              {{ rowLabel(field, rowIndex) }}
            </p>
            <button
              v-if="!disabled && rowsOf(field).length > (field.min_entries || 0)"
              type="button"
              class="repeater__remove t-fast"
              :aria-label="t('employees.fields.repeater.remove_named', { name: rowLabel(field, rowIndex) })"
              @click="removeRow(field, rowIndex)"
            >
              <UIcon
                name="i-heroicons-trash-20-solid"
                class="size-5"
                aria-hidden="true"
              />
              <span aria-hidden="true">{{ t('employees.fields.repeater.remove') }}</span>
            </button>
          </div>
          <div
            role="group"
            :aria-labelledby="`${inputId(field.id)}-${rowIndex}-title`"
          >
            <EmployeesPortalFieldRenderer
              :fields="field.fields"
              :model-value="row"
              :errors="errors"
              :id-prefix="idPrefix"
              :key-prefix="`${keyPrefix}${field.id}.${rowIndex}.`"
              :disabled="disabled"
              @update:model-value="setRow(field, rowIndex, $event)"
            />
          </div>
        </div>

        <button
          v-if="!disabled && (!field.max_entries || rowsOf(field).length < field.max_entries)"
          :ref="(el) => setAddButton(field.id, el)"
          type="button"
          class="repeater__add t-fast"
          @click="addRow(field)"
        >
          <UIcon
            name="i-heroicons-plus-20-solid"
            class="size-5"
            aria-hidden="true"
          />
          {{ field.add_label || t('employees.fields.repeater.add') }}
        </button>

        <p
          v-if="errorFor(field.id)"
          :id="`${inputId(field.id)}-error`"
          class="repeater__error"
        >
          <UIcon
            name="i-heroicons-exclamation-circle-16-solid"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          {{ messageFor(field, errorFor(field.id)) }}
        </p>
      </fieldset>

      <EmployeesPortalField
        v-else
        :field="field"
        :model-value="modelValue?.[field.id]"
        :input-id="inputId(field.id)"
        :error="errorFor(field.id) ? messageFor(field, errorFor(field.id)) : null"
        :disabled="disabled"
        @update:model-value="setValue(field.id, $event)"
      />
    </template>
  </div>
</template>

<script setup>
/**
 * Renders a hire's form from its fields (spec §5): only the fields whose
 * visible_when holds, each with its inline error, and repeaters as a list of
 * rows with add and remove. A repeater row renders its own fields through
 * this same component (one level deep; repeaters do not nest).
 *
 * The answers object is never mutated: every change emits a new one.
 */
import { computed, nextTick } from 'vue'
import EmployeesPortalField from '~/components/employees/portal/EmployeesPortalField.vue'
import { emptyRow, fieldDomId, visibleFields } from '~/lib/employees/fields'

const props = defineProps({
  fields: { type: Array, default: () => [] },
  modelValue: { type: Object, default: () => ({}) },
  errors: { type: Object, default: () => ({}) },
  idPrefix: { type: String, required: true },
  keyPrefix: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()

const shown = computed(() => visibleFields(props.fields, props.modelValue ?? {}))

// Stable keys for repeater rows, so removing the second row does not hand
// its inputs (and their focus) to the third.
const rowKeyStore = new Map()
let rowKeySeed = 0
function rowKeys(field) {
  const rows = rowsOf(field)
  let keys = rowKeyStore.get(field.id)
  if (!keys) {
    keys = []
    rowKeyStore.set(field.id, keys)
  }
  while (keys.length < rows.length) keys.push(`row-${++rowKeySeed}`)
  if (keys.length > rows.length) keys.length = rows.length
  return keys
}

const addButtons = new Map()
function setAddButton(id, el) {
  if (el) addButtons.set(id, el)
  else addButtons.delete(id)
}

function inputId(fieldId) {
  return fieldDomId(props.idPrefix, `${props.keyPrefix}${fieldId}`)
}

function errorFor(fieldId) {
  return props.errors?.[`${props.keyPrefix}${fieldId}`] ?? null
}

function messageFor(field, code) {
  if (code && typeof code === 'object') return code.message
  if (field.type === 'checkbox' && code === 'required') return t('employees.fields.errors.declare')
  return t(`employees.fields.errors.${code}`, {
    min: field.min_entries || 1,
    max: field.max_entries || 0,
  })
}

function repeaterDescribedBy(field) {
  return [
    field.help ? `${inputId(field.id)}-help` : null,
    errorFor(field.id) ? `${inputId(field.id)}-error` : null,
  ].filter(Boolean).join(' ') || null
}

function rowsOf(field) {
  const rows = props.modelValue?.[field.id]
  return Array.isArray(rows) ? rows : []
}

function rowLabel(field, index) {
  return t('employees.fields.repeater.row', { label: field.item_label || field.name, number: index + 1 })
}

function setValue(fieldId, value) {
  emit('update:modelValue', { ...(props.modelValue ?? {}), [fieldId]: value })
}

function setRow(field, index, row) {
  const rows = rowsOf(field).slice()
  rows[index] = row
  setValue(field.id, rows)
}

function addRow(field) {
  const rows = [...rowsOf(field), emptyRow(field)]
  setValue(field.id, rows)
  nextTick(() => {
    const first = document.getElementById(fieldDomId(props.idPrefix, `${props.keyPrefix}${field.id}.${rows.length - 1}.${field.fields[0]?.id}`))
    const target = first?.matches('input, select, textarea') ? first : first?.querySelector('input, select, textarea')
    target?.focus()
  })
}

function removeRow(field, index) {
  const rows = rowsOf(field).slice()
  rows.splice(index, 1)
  rowKeys(field).splice(index, 1)
  setValue(field.id, rows)
  nextTick(() => addButtons.get(field.id)?.focus())
}
</script>

<style scoped>
.fields {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.repeater {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-inline-size: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.repeater:focus {
  outline: none;
}

.repeater__legend {
  margin-block-end: 2px;
  padding: 0;
  color: var(--color-ink-900);
  font-size: var(--text-md);
  font-weight: var(--weight-semibold);
}

.repeater__optional {
  margin-inline-start: 6px;
  color: var(--color-ink-500);
  font-size: var(--text-sm);
  font-weight: var(--weight-regular);
}

.repeater__help {
  margin: 0;
  color: var(--color-ink-600);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
}

.repeater__row {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 14px 18px;
  border: 1px solid var(--color-edge);
  border-radius: var(--radius-xl);
  background: var(--color-surface-muted);
}

.repeater__row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.repeater__row-title {
  margin: 0;
  color: var(--color-ink-800);
  font-size: var(--text-base);
  font-weight: var(--weight-semibold);
}

.repeater__remove {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-block-size: 44px;
  margin-inline-end: -8px;
  padding-inline: 10px;
  border-radius: var(--radius-md);
  color: var(--color-state-danger);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  -webkit-tap-highlight-color: transparent;
}

.repeater__remove:active {
  background: var(--color-state-danger-surface);
}

.repeater__add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-block-size: 52px;
  border: 1.5px dashed var(--color-ink-400);
  border-radius: var(--radius-lg);
  color: var(--color-brand-700);
  font-size: var(--text-md);
  font-weight: var(--weight-medium);
  -webkit-tap-highlight-color: transparent;
}

.repeater__add:hover {
  border-color: var(--color-brand-400);
  background: var(--color-brand-50);
}

.repeater__add:active {
  background: var(--color-brand-100);
  transform: scale(0.99);
}

.repeater__error {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 0;
  color: var(--color-state-danger);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
}

@media (forced-colors: active) {
  .repeater__row,
  .repeater__add {
    border-color: CanvasText;
  }
}
</style>
