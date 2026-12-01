<template>
  <div class="auth-form auth-phone-field flex min-w-0 flex-col gap-1.5">
    <label :id="`${inputId}-label`" :for="inputId" class="input-label">
      {{ label || t('auth.phone.label') }}
      <span v-if="!required" class="auth-field-optional">{{ t('auth.phone.optional') }}</span>
    </label>

    <div class="auth-phone-control" dir="ltr">
      <span
        v-if="showCountryCode"
        class="auth-phone-code"
        aria-hidden="true"
      >+972</span>
      <input
        :id="inputId"
        ref="input"
        :value="display"
        :name="name"
        type="tel"
        inputmode="tel"
        autocomplete="tel"
        dir="ltr"
        :enterkeyhint="enterkeyhint"
        :placeholder="placeholder || t('auth.phone.placeholder')"
        :required="required ? true : null"
        :disabled="disabled ? true : null"
        :autofocus="autofocus ? true : null"
        :aria-invalid="message ? 'true' : null"
        :aria-describedby="describedBy"
        :class="[inputClass, showCountryCode ? 'auth-phone-input--coded' : '']"
        @input="onInput"
        @blur="onBlur"
      >
    </div>

    <div
      v-if="message"
      :id="`${inputId}-error`"
      class="has-error"
      role="alert"
      aria-live="polite"
    >
      <p>{{ message }}</p>
    </div>

    <p
      v-if="notice || $slots.notice"
      :id="`${inputId}-notice`"
      class="auth-field-note"
    >
      <slot name="notice">{{ notice }}</slot>
    </p>
  </div>
</template>

<script setup>
/**
 * Mobile phone field for sign-up, the post-sign-up phone step and account
 * settings.
 *
 * `v-model` carries the number to submit: E.164 when it parses, otherwise
 * what was typed, and the server judges the rest (it also rejects landlines,
 * which the bundled metadata cannot tell apart). Israel is the default, shown
 * by the "+972" code beside a number typed without its trunk 0; typing "+" or "00" switches to an
 * international number. The display is formatted as the visitor types, and
 * the format is checked on blur and on submit, never mid-keystroke.
 */
import '~/css/auth-form.css'
import { AUTH_INPUT_CLASS } from '~/lib/auth/field-ui'
import {
  formatPhoneInput,
  phoneForDisplay,
  phoneForSubmission,
  phoneFormatState,
} from '~/lib/auth/phone'

const props = defineProps({
  modelValue: { type: String, default: '' },
  name: { type: String, default: 'phone' },
  id: { type: String, default: null },
  label: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  required: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  // The always-visible line under the field (the WhatsApp notice on sign-up).
  notice: { type: String, default: '' },
  // An error from outside the field, such as the server's 422 on `phone`.
  error: { type: String, default: '' },
  // A vForm instance: its `errors` for this field are shown and cleared here.
  form: { type: Object, default: null },
  autofocus: { type: Boolean, default: false },
  enterkeyhint: { type: String, default: 'done' },
  // The quick modal's denser fields: still 44px for touch.
  compact: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue', 'blur'])

const { t } = useI18n()
const generatedId = useId()
const inputId = computed(() => props.id || `${props.name}-${generatedId}`)
const input = ref(null)
const display = ref(phoneForDisplay(props.modelValue))
const localError = ref('')

const inputClass = computed(() => `w-full border ${props.compact ? AUTH_INPUT_CLASS.replace('min-h-12', 'min-h-11') : AUTH_INPUT_CLASS} text-base`)

const formError = computed(() => {
  const errors = props.form?.errors
  return errors?.has?.(props.name) ? errors.get(props.name) : ''
})
const message = computed(() => props.error || formError.value || localError.value)

// The "+972" code appears beside a number typed without its leading 0, so
// "50-123-4567" reads as Israeli. It stays hidden for an empty field and for
// the local "050-..." form people usually type, which would otherwise read as
// "+972 050", and for a visitor's own "+" number.
const showCountryCode = computed(() => {
  const typed = display.value.trim()
  return typed !== '' && !typed.startsWith('+') && !typed.startsWith('0')
})

const describedBy = computed(() => [
  message.value ? `${inputId.value}-error` : null,
  props.notice ? `${inputId.value}-notice` : null,
].filter(Boolean).join(' ') || null)

// A parent resetting the model (or the settings page loading the saved
// number) redraws the field; our own emits round-trip without a re-format.
watch(() => props.modelValue, (value) => {
  if (value !== phoneForSubmission(display.value)) display.value = phoneForDisplay(value)
})

const clearErrors = () => {
  localError.value = ''
  if (props.form?.errors?.has?.(props.name)) props.form.errors.clear(props.name)
}

const onInput = (event) => {
  const raw = event.target.value
  // Formatting only appends separators, so the caret stays put while typing
  // at the end; mid-string edits keep the raw text until blur.
  const atEnd = event.target.selectionStart === raw.length
  display.value = atEnd ? formatPhoneInput(raw) : raw
  if (display.value !== raw) event.target.value = display.value
  clearErrors()
  emit('update:modelValue', phoneForSubmission(display.value) ?? '')
}

/**
 * @param {{ required?: boolean }} [options]
 * @returns {boolean} whether the field may be submitted
 */
const validate = ({ required = props.required } = {}) => {
  const state = phoneFormatState(display.value)
  if (state === 'empty') {
    localError.value = required ? t('auth.phone.errors.required') : ''
    return !required
  }
  if (state === 'invalid') {
    localError.value = t('auth.phone.errors.invalid')
    return false
  }
  localError.value = ''
  return true
}

const onBlur = (event) => {
  display.value = formatPhoneInput(display.value)
  // An empty field is only an error once the visitor tries to submit.
  if (display.value.trim()) validate()
  emit('blur', event)
}

const focus = () => input.value?.focus()

defineExpose({ validate, focus, inputId })
</script>

<style scoped>
.auth-phone-control {
  position: relative;
  display: flex;
}

.auth-phone-code {
  pointer-events: none;
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  display: flex;
  align-items: center;
  padding-inline: 1rem 0.75rem;
  border-inline-end: 1px solid var(--color-ink-200);
  margin-block: 0.625rem;
  color: var(--color-ink-600);
  font-size: var(--text-base);
  font-variant-numeric: tabular-nums;
}

.auth-phone-input--coded {
  padding-inline-start: 4.75rem;
}

.auth-phone-field input {
  font-variant-numeric: tabular-nums;
}
</style>
