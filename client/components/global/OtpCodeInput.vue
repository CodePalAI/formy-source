<template>
  <div
    class="otp-code-input relative inline-flex max-w-full"
    dir="ltr"
  >
    <input
      :id="id"
      ref="inputRef"
      :value="modelValue"
      type="text"
      inputmode="numeric"
      autocomplete="one-time-code"
      autocapitalize="off"
      autocorrect="off"
      :spellcheck="false"
      dir="ltr"
      :name="name"
      :disabled="disabled"
      :aria-label="ariaLabel || undefined"
      :aria-invalid="invalid ? 'true' : undefined"
      :aria-describedby="describedby || undefined"
      data-testid="otp-code-input"
      class="otp-code-input__field absolute inset-0 z-10 h-full w-full cursor-text appearance-none border-0 bg-transparent p-0 text-base text-transparent disabled:cursor-not-allowed"
      @input="onInput"
      @focus="onFocus"
      @blur="focused = false"
      @click="moveCaretToEnd"
      @keydown="onKeydown"
    >
    <div
      aria-hidden="true"
      class="flex min-w-0 items-center gap-1.5 sm:gap-2"
    >
      <span
        v-for="slot in slots"
        :key="slot.index"
        class="relative flex h-12 w-10 min-w-0 items-center justify-center rounded-lg border bg-white font-mono text-xl font-medium tabular-nums text-ink-950 transition-[border-color,box-shadow] duration-150 ease-out sm:h-14 sm:w-12 sm:text-2xl admin-dark:bg-neutral-950"
        :class="[
          slot.index === groupBreak ? 'ms-2 sm:ms-3' : '',
          invalid
            ? 'border-red-500 admin-dark:border-red-400'
            : slot.active
              ? 'border-(--color-focus-ring) ring-2 ring-(--color-focus-ring)/25 admin-dark:border-brand-400 admin-dark:ring-brand-400/30'
              : slot.char ? 'border-ink-300' : 'border-ink-200',
          disabled ? 'opacity-60' : '',
        ]"
      >
        {{ slot.char }}
        <span
          v-if="slot.caret"
          class="otp-code-input__caret absolute h-6 w-0.5 rounded-full bg-ink-900 sm:h-7"
        />
      </span>
    </div>
  </div>
</template>

<script setup>
// One real input under six drawn boxes. Reka's PinInput takes its direction
// from the app's RTL config, so its first box sat on the right and a code
// typed in reading order reached the server reversed. A single LTR field
// also accepts a pasted "482 913" and a password manager's autofill.
import { normalizeOtpCode } from '~/lib/otp-code.js'

const props = defineProps({
  modelValue: { type: String, default: '' },
  length: { type: Number, default: 6 },
  id: { type: String, default: undefined },
  name: { type: String, default: 'code' },
  ariaLabel: { type: String, default: '' },
  describedby: { type: String, default: '' },
  invalid: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  autofocus: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'complete'])

const inputRef = ref(null)
const focused = ref(false)
const groupBreak = computed(() => (props.length === 6 ? 3 : -1))

const slots = computed(() => {
  const value = props.modelValue || ''
  const activeIndex = Math.min(value.length, props.length - 1)
  return Array.from({ length: props.length }, (_, index) => ({
    index,
    char: value[index] || '',
    active: focused.value && !props.disabled && index === activeIndex,
    caret: focused.value && !props.disabled && index === value.length,
  }))
})

const moveCaretToEnd = () => {
  const el = inputRef.value
  if (!el) return
  const end = el.value.length
  el.setSelectionRange(end, end)
}

const onFocus = () => {
  focused.value = true
  moveCaretToEnd()
}

const onInput = (event) => {
  const previous = props.modelValue || ''
  const digits = normalizeOtpCode(event.target.value, props.length)
  if (event.target.value !== digits) event.target.value = digits
  emit('update:modelValue', digits)
  if (digits.length === props.length && digits !== previous) emit('complete', digits)
}

// Editing happens at the end only, so the drawn caret and the real one agree.
const onKeydown = (event) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
    event.preventDefault()
  }
}

const focus = (options) => {
  inputRef.value?.focus(options)
}

onMounted(() => {
  if (props.autofocus) nextTick(() => focus({ preventScroll: true }))
})

defineExpose({ focus })
</script>

<style scoped>
/* The drawn box carries focus; the global ring would outline the whole row. */
.otp-code-input__field:focus-visible {
  outline: none;
  box-shadow: none;
}

.otp-code-input__field {
  caret-color: transparent;
}

.otp-code-input__field::selection {
  background: transparent;
}

/* A password manager's fill would otherwise paint a tinted box over the slots. */
.otp-code-input__field:-webkit-autofill {
  -webkit-text-fill-color: transparent;
  transition: background-color 600000s 0s;
}

.otp-code-input__caret {
  animation: otp-caret-blink 1.1s steps(1, end) infinite;
}

@keyframes otp-caret-blink {
  0%, 55% { opacity: 1; }
  56%, 100% { opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .otp-code-input__caret {
    animation: none;
  }
}
</style>
