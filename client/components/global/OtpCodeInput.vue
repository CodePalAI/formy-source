<template>
  <div class="otp-code-input inline-flex max-w-full flex-col items-center">
    <div
      class="relative inline-flex max-w-full"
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
        @paste="onPaste"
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
    <button
      v-if="showPasteButton"
      type="button"
      data-testid="otp-paste-button"
      class="mt-3 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-ink-600 transition-colors duration-150 ease-out hover:bg-ink-100 hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus-ring) disabled:cursor-not-allowed disabled:opacity-60 admin-dark:text-neutral-300 admin-dark:hover:bg-neutral-800 admin-dark:hover:text-white"
      :disabled="disabled || pasting"
      @click="pasteFromClipboard"
    >
      <UIcon
        name="i-heroicons-clipboard-document"
        class="size-4 shrink-0"
        aria-hidden="true"
      />
      {{ t('otp_input.paste_code') }}
    </button>
    <p
      v-if="showPasteButton"
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ pasteMessage }}
    </p>
  </div>
</template>

<script setup>
// One real input under six drawn boxes. Reka's PinInput takes its direction
// from the app's RTL config, so its first box sat on the right and a code
// typed in reading order reached the server reversed. A single LTR field
// also accepts a pasted "482 913" and a password manager's autofill.
//
// The user should not have to type a code they just copied from their
// authenticator app: a full code pasted anywhere in the field replaces what
// was there and submits, and where the browser has already allowed this site
// to read the clipboard, a screen can let a copied code fill in by itself when
// it opens or the user comes back to the tab (clipboardAutofill). The field
// never asks for that permission on its own; it offers a "Paste code" button.
import { clipboardOtpCode, normalizeOtpCode } from '~/lib/otp-code.js'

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
  // Read a copied code from the clipboard without a click, where the browser
  // already allows it. Never prompts for the permission. Off by default: turn
  // it on only where submitting the code signs the user in or finishes a
  // setup, never where it confirms a change to their security.
  clipboardAutofill: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'complete'])

const { t } = useI18n()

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

// The last code this field filled in from a paste or the clipboard, so coming
// back to the tab with the same code still copied does not submit it again.
let lastFilledCode = ''

const fillCode = (code) => {
  lastFilledCode = code
  pasteMessage.value = ''
  if (inputRef.value && inputRef.value.value !== code) inputRef.value.value = code
  emit('update:modelValue', code)
  emit('complete', code)
}

// A pasted full code replaces the field, even when it already held a few
// digits; otherwise "12" followed by a pasted "482913" became "124829".
const onPaste = (event) => {
  if (props.disabled) return
  const code = normalizeOtpCode(event.clipboardData?.getData('text') ?? '', props.length)
  if (code.length !== props.length) return
  event.preventDefault()
  fillCode(code)
}

const clipboardReadable = ref(false)
const clipboardPermission = ref('unknown')
const pasting = ref(false)
const pasteMessage = ref('')
let permissionStatus = null
let autoReading = false
let unmounted = false

const showPasteButton = computed(() => clipboardReadable.value
  && clipboardPermission.value !== 'denied'
  && (clipboardPermission.value !== 'granted' || !props.clipboardAutofill))

const onPermissionChange = () => {
  clipboardPermission.value = permissionStatus?.state || 'unknown'
}

// Firefox and older Safari do not know the "clipboard-read" permission and
// throw; the field then simply keeps the paste button.
const watchClipboardPermission = async () => {
  if (!navigator.permissions?.query) return
  try {
    const status = await navigator.permissions.query({ name: 'clipboard-read' })
    if (unmounted) return
    permissionStatus = status
    onPermissionChange()
    permissionStatus.addEventListener?.('change', onPermissionChange)
  } catch {
    permissionStatus = null
  }
}

const autofillFromClipboard = async () => {
  if (!props.clipboardAutofill || props.disabled || autoReading || unmounted) return
  if (!clipboardReadable.value || document.visibilityState === 'hidden') return
  if (permissionStatus) onPermissionChange()
  // Only an existing grant: reading without one would show the browser's
  // permission prompt or Safari's paste bubble the user did not ask for.
  if (clipboardPermission.value !== 'granted') return
  autoReading = true
  try {
    const code = clipboardOtpCode(await navigator.clipboard.readText(), props.length)
    if (!code || code === lastFilledCode || code === props.modelValue || props.disabled || unmounted) return
    fillCode(code)
  } catch {
    // The page lost focus or the browser refused; the user can still paste.
  } finally {
    autoReading = false
  }
}

const pasteFromClipboard = async () => {
  if (props.disabled || pasting.value) return
  pasting.value = true
  pasteMessage.value = ''
  try {
    const code = normalizeOtpCode(await navigator.clipboard.readText(), props.length)
    if (code.length === props.length) {
      fillCode(code)
      return
    }
    pasteMessage.value = t('otp_input.paste_no_code')
  } catch {
    pasteMessage.value = t('otp_input.paste_failed')
  } finally {
    pasting.value = false
  }
  focus()
}

const onVisibilityChange = () => {
  if (document.visibilityState === 'visible') autofillFromClipboard()
}

onMounted(() => {
  if (props.autofocus) nextTick(() => focus({ preventScroll: true }))
  clipboardReadable.value = typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function'
  if (!clipboardReadable.value) return
  window.addEventListener('focus', autofillFromClipboard)
  document.addEventListener('visibilitychange', onVisibilityChange)
  watchClipboardPermission().then(autofillFromClipboard)
})

onBeforeUnmount(() => {
  unmounted = true
  window.removeEventListener('focus', autofillFromClipboard)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  permissionStatus?.removeEventListener?.('change', onPermissionChange)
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
