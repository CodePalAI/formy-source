<template>
  <div
    :id="id"
    class="choices"
    :role="multiple ? 'group' : 'radiogroup'"
    :aria-labelledby="labelledby"
    :aria-describedby="describedby || null"
    :aria-invalid="invalid ? 'true' : null"
    :aria-required="required && !multiple ? 'true' : null"
  >
    <label
      v-for="option in options"
      :key="option.value"
      class="choice t-fast"
      :data-checked="isChecked(option.value) ? 'true' : null"
      :data-invalid="invalid ? 'true' : null"
      :data-disabled="disabled ? 'true' : null"
    >
      <input
        :type="multiple ? 'checkbox' : 'radio'"
        class="choice__input"
        :name="name"
        :value="option.value"
        :checked="isChecked(option.value)"
        :disabled="disabled"
        @change="toggle(option.value, $event.target.checked)"
      >
      <span class="choice__text">
        <span class="choice__label">{{ option.label }}</span>
        <span
          v-if="option.description"
          class="choice__description"
        >{{ option.description }}</span>
      </span>
    </label>
  </div>
</template>

<script setup>
/**
 * A short list of choices as full-width cards, each a native radio (or
 * checkbox) inside its label: arrow keys, the form's name grouping and a
 * screen reader's "1 of 3" all come from the browser. Used for short selects
 * in the hire's forms and for the pension choice.
 */
const props = defineProps({
  modelValue: { type: [String, Array], default: null },
  options: { type: Array, required: true },
  multiple: { type: Boolean, default: false },
  name: { type: String, required: true },
  id: { type: String, default: null },
  labelledby: { type: String, default: null },
  describedby: { type: String, default: null },
  invalid: { type: Boolean, default: false },
  required: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])

function isChecked(value) {
  return props.multiple
    ? Array.isArray(props.modelValue) && props.modelValue.includes(value)
    : props.modelValue === value
}

function toggle(value, checked) {
  if (!props.multiple) {
    if (checked) emit('update:modelValue', value)
    return
  }
  const current = Array.isArray(props.modelValue) ? props.modelValue : []
  emit('update:modelValue', checked
    ? [...current.filter(entry => entry !== value), value]
    : current.filter(entry => entry !== value))
}
</script>

<style scoped>
.choices {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.choice {
  position: relative;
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

.choice:hover {
  border-color: var(--color-ink-400);
}

.choice:active {
  background: var(--color-surface-sunken);
}

.choice[data-checked='true'] {
  border-color: var(--color-brand-500);
  background: var(--color-brand-50);
  box-shadow: inset 0 0 0 1px var(--color-brand-500);
}

.choice[data-invalid='true']:not([data-checked='true']) {
  border-color: var(--color-state-danger);
}

.choice[data-disabled='true'] {
  cursor: default;
  opacity: 0.7;
}

.choice:focus-within {
  outline: 2px solid var(--color-focus-ring);
  outline-offset: 2px;
}

.choice:focus-within:not(:has(:focus-visible)) {
  outline: none;
}

.choice__input {
  flex: none;
  inline-size: 22px;
  block-size: 22px;
  margin: 1px 0 0;
  accent-color: var(--color-brand-600);
  cursor: inherit;
}

.choice__input:focus-visible {
  outline: none;
  box-shadow: none;
}

.choice__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-inline-size: 0;
}

.choice__label {
  color: var(--color-ink-900);
  font-size: var(--text-md);
  font-weight: var(--weight-medium);
  line-height: var(--leading-snug);
}

.choice__description {
  color: var(--color-ink-600);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
}

@media (prefers-contrast: more) {
  .choice {
    border-color: var(--color-ink-600);
  }
}

@media (forced-colors: active) {
  .choice {
    border-color: CanvasText;
  }

  .choice[data-checked='true'] {
    border-color: Highlight;
    box-shadow: inset 0 0 0 2px Highlight;
  }
}
</style>
