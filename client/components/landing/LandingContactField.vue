<template>
  <!--
    LandingContactField — floating-label input/textarea used by
    LandingContact.vue. Free text follows its own content (`fieldDir`), and
    `dir="ltr"` is for fields like email/phone where left-to-right reading
    is natural even inside an RTL form.
  -->
  <div class="lpcf-field text-start">
    <label
      :for="id"
      class="lpcf relative block text-start"
      :class="{ 'lpcf-invalid': !!error }"
    >
      <textarea
        v-if="type === 'textarea'"
        :id="id"
        :value="modelValue"
        :rows="rows"
        :dir="fieldDirection"
        :required="required"
        :aria-invalid="!!error"
        :aria-describedby="describedBy"
        class="lpcf-input lpcf-textarea peer"
        :placeholder="floating ? ' ' : label"
        @input="onInput"
        @blur="$emit('blur', $event)"
      />
      <input
        v-else
        :id="id"
        :type="type"
        :value="modelValue"
        :dir="fieldDirection"
        :inputmode="inputmode"
        :autocomplete="autocomplete"
        :required="required"
        :aria-invalid="!!error"
        :aria-describedby="describedBy"
        class="lpcf-input peer"
        :class="{ 'text-end': align === 'end' }"
        :placeholder="floating ? ' ' : label"
        @input="onInput"
        @blur="$emit('blur', $event)"
      >
      <span
        v-if="floating"
        class="lpcf-label"
        :class="alignLabelClass"
      >
        {{ label }}<span v-if="required" class="text-rose-600" aria-hidden="true">*</span>
      </span>
    </label>
    <!--
      Hint and error live OUTSIDE the <label>: <label> only accepts phrasing
      content, so a <p> child is invalid HTML, and its text would be folded
      into the field's accessible name on top of being announced again via
      aria-describedby.
    -->
    <p
      v-if="hint && !error"
      :id="`${id}-hint`"
      class="mt-1.5 text-xs text-ink-500 leading-relaxed"
    >
      {{ hint }}
    </p>
    <p
      v-if="error"
      :id="`${id}-error`"
      class="mt-1.5 text-xs font-medium text-rose-600"
    >
      {{ error }}
    </p>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { inputDir } from '~/lib/bidi.js'

const props = defineProps({
  id: { type: String, required: true },
  modelValue: { type: [String, Number], default: '' },
  label: { type: String, required: true },
  type: { type: String, default: 'text' },
  rows: { type: Number, default: 4 },
  required: { type: Boolean, default: false },
  autocomplete: { type: String, default: undefined },
  inputmode: { type: String, default: undefined },
  dir: { type: String, default: null },
  align: { type: String, default: 'start' },
  hint: { type: String, default: '' },
  error: { type: String, default: '' },
  floating: { type: Boolean, default: true },
})

const emit = defineEmits(['update:modelValue', 'blur'])

const describedBy = computed(() => {
  if (props.error) return `${props.id}-error`
  if (props.hint) return `${props.id}-hint`
  return undefined
})

const fieldDirection = computed(() => inputDir({ dir: props.dir, type: props.type, value: props.modelValue }))

const alignLabelClass = computed(() => (props.align === 'end' ? 'lpcf-label-end' : ''))

function onInput(event) {
  emit('update:modelValue', event.target?.value ?? '')
}
</script>

<style scoped>
.lpcf {
  display: block;
}

.lpcf-input {
  width: 100%;
  min-height: 3.25rem;
  border-radius: 0.85rem;
  /* ink-400 is the lightest ink stop that still outlines the field at
   * roughly the 3:1 a control boundary needs on white. */
  border: 1px solid var(--color-ink-400);
  background: white;
  padding: 1.1rem 1rem 0.55rem;
  font-size: 0.95rem;
  color: var(--color-ink-900);
  transition: border-color 160ms ease, box-shadow 160ms ease, background 160ms ease;
}
.lpcf-textarea {
  padding-top: 1.5rem;
  resize: vertical;
  min-height: 6.5rem;
  line-height: 1.55;
}
.lpcf-input::placeholder {
  color: transparent;
}
.lpcf-input:hover {
  border-color: var(--color-ink-500);
}
.lpcf-input:focus {
  outline: none;
  border-color: var(--color-brand-500);
  box-shadow: 0 0 0 1px var(--color-brand-500), 0 0 0 5px color-mix(in srgb, var(--color-brand-500) 18%, transparent);
}

.lpcf-label {
  pointer-events: none;
  position: absolute;
  inset-inline-start: 1rem;
  top: 1rem;
  font-size: 0.95rem;
  color: var(--color-ink-500);
  background: transparent;
  padding: 0 0.25rem;
  transform: translateY(0);
  /* Animate the float via transform (compositable) instead of `top`, which
   * forces layout/reflow on every focus and is flagged as a non-composited
   * animation by Lighthouse. */
  transition: transform 140ms ease, font-size 140ms ease, color 140ms ease;
}
.lpcf-label-end {
  inset-inline-start: auto;
  inset-inline-end: 1rem;
}

.lpcf-input:focus ~ .lpcf-label,
.lpcf-input:not(:placeholder-shown) ~ .lpcf-label {
  transform: translateY(-1.55rem);
  font-size: 0.75rem;
  color: var(--color-ink-600);
  background: white;
}
.lpcf-input:focus ~ .lpcf-label {
  color: var(--color-brand-700);
}

.lpcf-invalid .lpcf-input {
  border-color: rgb(244 63 94);
  background: rgba(255, 241, 242, 0.6);
}
.lpcf-invalid .lpcf-input:focus {
  box-shadow: 0 0 0 1px rgb(244 63 94), 0 0 0 5px rgba(244, 63, 94, 0.18);
}
.lpcf-invalid .lpcf-input:focus ~ .lpcf-label,
.lpcf-invalid .lpcf-input:not(:placeholder-shown) ~ .lpcf-label {
  color: rgb(225 29 72);
}

@media (min-width: 1024px) and (max-height: 860px) {
  .lpcf-input {
    border-radius: 0.7rem;
    padding: 0.85rem 0.85rem 0.45rem;
    font-size: 0.875rem;
  }

  .lpcf-textarea {
    min-height: 5.7rem;
    padding-top: 1.2rem;
    line-height: 1.45;
  }

  .lpcf-label {
    inset-inline-start: 0.85rem;
    top: 0.72rem;
    font-size: 0.875rem;
  }

  .lpcf-label-end {
    inset-inline-start: auto;
    inset-inline-end: 0.85rem;
  }

  .lpcf-input:focus ~ .lpcf-label,
  .lpcf-input:not(:placeholder-shown) ~ .lpcf-label {
    top: -0.5rem;
    font-size: 0.68rem;
  }

  .lpcf-field p {
    margin-top: 0.35rem;
  }
}
</style>
