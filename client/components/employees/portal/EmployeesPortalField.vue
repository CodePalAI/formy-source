<template>
  <div
    v-if="field.type === 'nf-text'"
    class="field-static"
    v-html="staticHtml"
  />

  <div
    v-else-if="field.type === 'checkbox'"
    class="field"
  >
    <label
      class="declare t-fast"
      :data-checked="modelValue === true ? 'true' : null"
      :data-invalid="error ? 'true' : null"
    >
      <input
        :id="inputId"
        type="checkbox"
        class="declare__box"
        :checked="modelValue === true"
        :disabled="disabled"
        :aria-describedby="describedBy"
        :aria-invalid="error ? 'true' : null"
        :aria-required="field.required ? 'true' : null"
        @change="emit('update:modelValue', $event.target.checked)"
      >
      <span class="declare__text">{{ field.name }}</span>
    </label>
    <p
      v-if="field.help"
      :id="helpId"
      class="field__help"
    >
      {{ field.help }}
    </p>
    <p
      v-if="error"
      :id="errorId"
      class="field__error"
    >
      <UIcon
        name="i-heroicons-exclamation-circle-16-solid"
        class="mt-0.5 size-4 shrink-0"
        aria-hidden="true"
      />
      {{ error }}
    </p>
  </div>

  <div
    v-else
    class="field"
  >
    <component
      :is="usesChoices ? 'p' : 'label'"
      :id="labelId"
      class="field__label"
      :for="usesChoices ? null : inputId"
    >
      {{ field.name }}
      <span
        v-if="!field.required"
        class="field__optional"
      >{{ t('employees.fields.optional') }}</span>
    </component>
    <p
      v-if="field.help"
      :id="helpId"
      class="field__help"
    >
      {{ field.help }}
    </p>

    <EmployeesPortalChoiceCards
      v-if="usesChoices"
      :id="inputId"
      :model-value="modelValue"
      :options="choiceOptions"
      :multiple="field.multiple"
      :name="inputId"
      :labelledby="labelId"
      :describedby="describedBy"
      :invalid="Boolean(error)"
      :required="field.required"
      :disabled="disabled"
      @update:model-value="emit('update:modelValue', $event)"
    />

    <select
      v-else-if="field.type === 'select'"
      :id="inputId"
      class="field__control field__select"
      :value="modelValue ?? ''"
      :disabled="disabled"
      :aria-describedby="describedBy"
      :aria-invalid="error ? 'true' : null"
      :aria-required="field.required ? 'true' : null"
      @change="emit('update:modelValue', $event.target.value || null)"
    >
      <option value="">
        {{ field.placeholder || t('employees.fields.choose') }}
      </option>
      <option
        v-for="option in field.options"
        :key="option.id"
        :value="option.name"
      >
        {{ option.name }}
      </option>
    </select>

    <textarea
      v-else-if="field.type === 'text' && field.multi_lines"
      :id="inputId"
      class="field__control field__textarea"
      rows="3"
      :dir="fieldDir(modelValue)"
      :value="modelValue ?? ''"
      :placeholder="field.placeholder"
      :disabled="disabled"
      :aria-describedby="describedBy"
      :aria-invalid="error ? 'true' : null"
      :aria-required="field.required ? 'true' : null"
      @input="emit('update:modelValue', $event.target.value)"
    />

    <input
      v-else
      :id="inputId"
      class="field__control"
      :type="inputType"
      :inputmode="inputMode"
      :autocomplete="autocomplete"
      :dir="ltrValue || inputType === 'date' ? 'ltr' : fieldDir(modelValue)"
      :data-ltr="ltrValue ? 'true' : null"
      :value="modelValue ?? ''"
      :placeholder="field.placeholder"
      :disabled="disabled"
      :aria-describedby="describedBy"
      :aria-invalid="error ? 'true' : null"
      :aria-required="field.required ? 'true' : null"
      @input="emit('update:modelValue', $event.target.value)"
    >

    <p
      v-if="error"
      :id="errorId"
      class="field__error"
    >
      <UIcon
        name="i-heroicons-exclamation-circle-16-solid"
        class="mt-0.5 size-4 shrink-0"
        aria-hidden="true"
      />
      {{ error }}
    </p>
  </div>
</template>

<script setup>
/**
 * One field of a hire's form (spec §5), as a native control: the phone's own
 * keyboard for numbers, email and phone, its own date picker, and short
 * choices as cards. The label names it, the help and the inline error are
 * tied to it with aria-describedby, and an optional field says so in words
 * rather than marking the required ones with a star.
 */
import { computed } from 'vue'
import EmployeesPortalChoiceCards from '~/components/employees/portal/EmployeesPortalChoiceCards.vue'
import { sanitizeStaticHtml } from '~/lib/employees/fields'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  field: { type: Object, required: true },
  modelValue: { type: [String, Number, Boolean, Array], default: null },
  inputId: { type: String, required: true },
  error: { type: String, default: null },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()

const CHOICE_LIMIT = 6

const labelId = computed(() => `${props.inputId}-label`)
const helpId = computed(() => `${props.inputId}-help`)
const errorId = computed(() => `${props.inputId}-error`)
const describedBy = computed(() => [
  props.field.help ? helpId.value : null,
  props.error ? errorId.value : null,
].filter(Boolean).join(' ') || null)

const usesChoices = computed(() => props.field.type === 'select'
  && (props.field.multiple || props.field.options.length <= CHOICE_LIMIT))

const choiceOptions = computed(() => (props.field.options ?? []).map(option => ({ value: option.name, label: option.name })))

const inputType = computed(() => ({
  email: 'email',
  phone_number: 'tel',
  date: 'date',
}[props.field.type] ?? 'text'))

const inputMode = computed(() => ({
  number: 'decimal',
  email: 'email',
  phone_number: 'tel',
}[props.field.type] ?? null))

const autocomplete = computed(() => ({
  email: 'email',
  phone_number: 'tel',
}[props.field.type] ?? 'off'))

const ltrValue = computed(() => ['email', 'phone_number', 'number'].includes(props.field.type))

const staticHtml = computed(() => sanitizeStaticHtml(props.field.content))
</script>

<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field__label {
  margin: 0;
  color: var(--color-ink-900);
  font-size: var(--text-md);
  font-weight: var(--weight-medium);
  line-height: var(--leading-snug);
}

.field__optional {
  margin-inline-start: 6px;
  color: var(--color-ink-500);
  font-size: var(--text-sm);
  font-weight: var(--weight-regular);
}

.field__help {
  margin: 0;
  color: var(--color-ink-600);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
}

.field__control {
  inline-size: 100%;
  min-block-size: 52px;
  margin-block-start: 2px;
  padding: 12px 14px;
  border: 1.5px solid var(--color-ink-500);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: var(--color-ink-900);
  font: inherit;
  font-size: max(1rem, var(--text-md));
  line-height: var(--leading-snug);
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}

.field__control::placeholder {
  color: var(--color-ink-500);
}

.field__control[data-ltr='true'] {
  text-align: end;
}

.field__control:focus-visible,
.field__control:focus {
  border-color: var(--color-brand-600);
  outline: 2px solid transparent;
  outline-offset: 2px;
  box-shadow: 0 0 0 3px rgb(37 99 235 / 0.24);
}

.field__control[aria-invalid='true'] {
  border-color: var(--color-state-danger);
}

.field__control[aria-invalid='true']:focus {
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--color-state-danger) 22%, transparent);
}

.field__control:disabled {
  border-color: var(--color-ink-200);
  background: var(--color-surface-sunken);
  color: var(--color-ink-700);
}

.field__textarea {
  min-block-size: 104px;
  resize: vertical;
  field-sizing: content;
}

.field__select {
  appearance: none;
  padding-inline-end: 44px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='%2352526a'%3E%3Cpath fill-rule='evenodd' d='M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z' clip-rule='evenodd'/%3E%3C/svg%3E");
  background-position: left 14px center;
  background-repeat: no-repeat;
  background-size: 20px;
}

[dir='ltr'] .field__select {
  background-position: right 14px center;
}

.field__error {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 2px 0 0;
  color: var(--color-state-danger);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  line-height: var(--leading-snug);
}

.declare {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-block-size: 56px;
  padding: 15px 14px;
  border: 1.5px solid var(--color-ink-300);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.declare:active {
  background: var(--color-surface-sunken);
}

.declare[data-checked='true'] {
  border-color: var(--color-brand-500);
  background: var(--color-brand-50);
}

.declare[data-invalid='true']:not([data-checked='true']) {
  border-color: var(--color-state-danger);
}

.declare:focus-within:has(:focus-visible) {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.declare__box {
  flex: none;
  inline-size: 24px;
  block-size: 24px;
  margin: 0;
  accent-color: var(--color-brand-600);
}

.declare__box:focus-visible {
  outline: none;
  box-shadow: none;
}

.declare__text {
  color: var(--color-ink-900);
  font-size: var(--text-md);
  line-height: var(--leading-normal);
}

.field-static {
  color: var(--color-ink-700);
  font-size: var(--text-md);
  line-height: var(--leading-normal);
}

.field-static :deep(p) {
  margin: 0 0 8px;
}

.field-static :deep(ul),
.field-static :deep(ol) {
  margin: 0 0 8px;
  padding-inline-start: 20px;
}

.field-static :deep(ul) {
  list-style: disc;
}

.field-static :deep(ol) {
  list-style: decimal;
}

.field-static :deep(strong) {
  color: var(--color-ink-900);
  font-weight: var(--weight-semibold);
}

@media (prefers-contrast: more) {
  .field__control,
  .declare {
    border-color: var(--color-ink-700);
  }
}

@media (forced-colors: active) {
  .field__control,
  .declare {
    border-color: CanvasText;
  }

  .field__control:focus {
    outline: 2px solid Highlight;
  }
}
</style>
