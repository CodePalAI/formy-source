<template>
  <UCheckbox
    v-if="kind === 'checkbox'"
    :model-value="modelValue === true || modelValue === 'true'"
    :label="label"
    :ui="{ root: 'min-h-11 items-center' }"
    @update:model-value="emit('update:modelValue', $event)"
  />

  <USelectMenu
    v-else-if="kind === 'multi'"
    ref="control"
    :model-value="Array.isArray(modelValue) ? modelValue : []"
    :items="options"
    multiple
    :placeholder="placeholder"
    :aria-label="label"
    class="w-full"
    :ui="{ base: dense ? 'min-h-9' : 'min-h-11' }"
    @update:model-value="emit('update:modelValue', $event)"
  />

  <select
    v-else-if="kind === 'select'"
    ref="control"
    class="batch-fill-input"
    :class="{ 'batch-fill-input--dense': dense }"
    :value="modelValue ?? ''"
    :aria-label="label"
    @change="emit('update:modelValue', $event.target.value || null)"
    @keydown="onKeydown"
  >
    <option value="">
      {{ placeholder || $t('batch_fill.editor.choose') }}
    </option>
    <option
      v-for="option in options"
      :key="option"
      :value="option"
    >
      {{ option }}
    </option>
    <option
      v-if="modelValue && !options.includes(modelValue)"
      :value="modelValue"
    >
      {{ modelValue }}
    </option>
  </select>

  <input
    v-else
    ref="control"
    class="batch-fill-input"
    :class="{ 'batch-fill-input--dense': dense, 'tabular-nums': kind === 'number' }"
    :type="inputType"
    :inputmode="kind === 'number' ? 'decimal' : undefined"
    :dir="ltr ? 'ltr' : fieldDir(inputValue)"
    :value="inputValue"
    :placeholder="placeholder"
    :aria-label="label"
    :aria-invalid="invalid || undefined"
    :aria-describedby="describedBy || undefined"
    autocomplete="off"
    @input="onInput"
    @keydown="onKeydown"
  >
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import { readNumber } from '~/lib/batch-fill/parse.js'
import { fieldDir } from '~/lib/bidi.js'

/**
 * One field's input, sized for a grid cell (`dense`) or for a sheet. Values
 * leave in the shape the form stores: a number as a number, a date as
 * YYYY-MM-DD, several choices as a list. Enter commits, Escape cancels, Tab
 * moves on, so the grid keeps its keyboard rhythm.
 */
const props = defineProps({
  field: { type: Object, required: true },
  modelValue: { type: [String, Number, Boolean, Array], default: null },
  label: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  dense: { type: Boolean, default: false },
  autofocus: { type: Boolean, default: false },
  invalid: { type: Boolean, default: false },
  describedBy: { type: String, default: '' },
  /** A first keystroke that started the edit, typed into the empty input. */
  seed: { type: String, default: null },
})

const emit = defineEmits(['update:modelValue', 'commit', 'cancel', 'tab'])

const control = ref(null)

const kind = computed(() => {
  switch (props.field?.type) {
    case 'checkbox': return 'checkbox'
    case 'multi_select': return 'multi'
    case 'select': return 'select'
    case 'number':
    case 'rating':
    case 'scale':
    case 'slider': return 'number'
    case 'date': return 'date'
    default: return 'text'
  }
})

const options = computed(() => {
  const type = props.field?.type
  const list = props.field?.[type]?.options ?? []
  return list.map(option => option?.name).filter(name => typeof name === 'string' && name !== '')
})

const inputType = computed(() => {
  if (kind.value === 'date') {
    if (props.field?.time_only) return 'time'
    return props.field?.with_time ? 'datetime-local' : 'date'
  }
  return { email: 'email', url: 'url', phone_number: 'tel' }[props.field?.type] ?? 'text'
})

const ltr = computed(() => ['email', 'url', 'phone_number'].includes(props.field?.type) || kind.value === 'number' || kind.value === 'date')

const inputValue = computed(() => {
  const value = props.modelValue
  if (value === null || value === undefined) return ''
  if (kind.value === 'date' && props.field?.with_time && typeof value === 'string') return value.slice(0, 16)
  return String(value)
})

function onInput(event) {
  const raw = event.target.value
  if (kind.value === 'number') {
    const number = readNumber(raw)
    emit('update:modelValue', raw === '' ? null : (number ?? raw))
    return
  }
  emit('update:modelValue', raw === '' ? null : raw)
}

function onKeydown(event) {
  if (event.key === 'Enter') {
    event.preventDefault()
    emit('commit', { direction: event.shiftKey ? -1 : 1 })
  } else if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    emit('cancel')
  } else if (event.key === 'Tab') {
    event.preventDefault()
    emit('tab', { direction: event.shiftKey ? -1 : 1 })
  }
}

onMounted(() => {
  if (!props.autofocus) return
  nextTick(() => {
    const element = control.value?.$el ?? control.value
    const input = element?.matches?.('input, select, button') ? element : element?.querySelector?.('input, select, button')
    if (!input) return
    input.focus({ preventScroll: true })
    if (props.seed !== null && input.tagName === 'INPUT') {
      input.value = props.seed
      onInput({ target: input })
    } else if (input.select && input.tagName === 'INPUT' && input.type !== 'date') {
      input.select()
    }
  })
})

defineExpose({ focus: () => (control.value?.$el ?? control.value)?.focus?.() })
</script>

<style scoped>
.batch-fill-input {
  width: 100%;
  min-height: 2.75rem;
  border-radius: 0.5rem;
  border: 1px solid var(--color-stroke-strong);
  background: var(--color-surface);
  padding: 0.375rem 0.625rem;
  font-size: var(--text-sm);
  color: var(--color-ink-900);
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}

.batch-fill-input--dense {
  min-height: 2.25rem;
  border-radius: 0.375rem;
}

.batch-fill-input:focus-visible {
  outline: none;
  border-color: var(--color-brand-500);
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--color-brand-500) 24%, transparent);
}

.batch-fill-input[aria-invalid='true'] {
  border-color: var(--color-red-700);
}

@media (pointer: coarse) {
  .batch-fill-input {
    font-size: var(--text-base);
  }
}

@media (prefers-reduced-motion: reduce) {
  .batch-fill-input {
    transition: none;
  }
}
</style>
