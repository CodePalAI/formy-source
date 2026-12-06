<template>
  <!--
    Formy MVP (Phase 5D): editor save-state pill.

    Encapsulates the four save lifecycle states surfaced by working_form store:
      - idle    → no save attempt yet (faint em-dash placeholder)
      - saving  → autosave or manual save in flight (pulsing brand dot)
      - saved   → most recent save succeeded (steady green dot + he-IL HH:MM)
      - error   → most recent save failed (red dot + clickable retry)

    Reads `lastSavedAt`, `isSaving`, `saveError` directly from the store via
    `storeToRefs` so this component stays a self-contained presentation unit
    and can be embedded anywhere the navbar wants without prop wiring.
    The error state emits `retry` so the parent (navbar) can forward to its
    existing `save-form` handler — keeps the save pipeline owned by the parent.
  -->
  <UTooltip
    :text="tooltipText"
    :content="{ side: 'bottom' }"
    :ui="{ content: 'h-auto max-w-xs py-2', text: 'whitespace-normal break-words' }"
    :disabled="!tooltipText"
    arrow
  >
    <!-- Keep the tooltip anchor mounted when a status becomes a retry button. -->
    <span class="inline-flex">
      <component
        :is="state === 'error' && isRetryableError ? 'button' : 'span'"
        :type="state === 'error' && isRetryableError ? 'button' : undefined"
        :role="state === 'error' && isRetryableError ? undefined : 'status'"
        aria-live="polite"
        :aria-label="ariaLabel"
        :class="containerClasses"
        @click="state === 'error' && isRetryableError ? emit('retry') : null"
      >
        <span
          aria-hidden="true"
          class="relative inline-flex h-1.5 w-1.5 shrink-0 rounded-full"
          :class="dotClasses"
        >
          <span
            v-if="state === 'saving'"
            class="absolute inset-0 rounded-full bg-brand-500 opacity-60 motion-safe:animate-ping motion-reduce:hidden"
          />
        </span>
        <span class="truncate">{{ label }}</span>
      </component>
    </span>
  </UTooltip>
</template>

<script setup>
import { computed } from 'vue'
import { storeToRefs } from 'pinia'

const props = defineProps({
  // 'pill' (default, back-compat) renders a bordered chip with colored background.
  // 'inline' renders muted text + a small status dot for embedding inline next
  // to a primary CTA without competing for attention (used by the navbar).
  variant: {
    type: String,
    default: 'pill',
    validator: (v) => ['pill', 'inline'].includes(v),
  },
  // A guest's form has nowhere to be saved until they sign up, so the idle
  // state says when it will be: on publish, into a free account.
  guest: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['retry'])

const workingFormStore = useWorkingFormStore()
const { lastSavedAt, isSaving, saveError } = storeToRefs(workingFormStore)
const { t } = useI18n()

const failureMessageKeys = {
  validation: 'editor.save_errors.preflight_failed',
  offline: 'editor.save_errors.failure_offline',
  network: 'editor.save_errors.failure_network',
  timeout: 'editor.save_errors.failure_timeout',
  conflict: 'editor.save_errors.failure_conflict',
  unconfirmed: 'editor.save_errors.failure_unconfirmed',
  permission: 'editor.save_errors.failure_permission',
  payload_too_large: 'editor.save_errors.failure_too_large',
  rate_limited: 'editor.save_errors.failure_rate_limited',
  server: 'editor.save_errors.failure_server',
  workspace: 'editor.save_errors.failure_workspace',
  form_missing: 'editor.save_errors.failure_form_missing',
  plan_limit: 'editor.save_errors.failure_plan_limit',
  email_verification_required: 'editor.save_errors.failure_email_verification',
  authentication_required: 'editor.save_errors.failure_authentication_required',
  validation_unknown: 'editor.save_errors.failure_validation_unknown',
  unknown: 'editor.save_errors.failure_unknown',
}

const nonRetryableErrors = new Set([
  'conflict',
  'unconfirmed',
  'form_missing',
  'permission',
  'payload_too_large',
  'plan_limit',
  'email_verification_required',
  'authentication_required',
])

// he-IL hour:minute formatter — exact seconds are intentionally hidden so the
// pill stays calm; matches Phase 5D copy in `editor.save.saved_at`.
const hebrewTimeFormatter = computed(
  () => new Intl.DateTimeFormat('he-IL', { hour: '2-digit', minute: '2-digit' })
)

const state = computed(() => {
  if (isSaving.value) return 'saving'
  if (saveError.value) return 'error'
  if (lastSavedAt.value) return 'saved'
  return 'idle'
})

const lastSavedAtDisplay = computed(() => {
  if (!lastSavedAt.value) return null
  try {
    return hebrewTimeFormatter.value.format(lastSavedAt.value)
  } catch {
    return null
  }
})

const label = computed(() => {
  switch (state.value) {
    case 'saving':
      return t('editor.save.saving')
    case 'error':
      return saveError.value === 'authentication_required'
        ? t('editor.save.authentication_required')
        : t('editor.save.save_error')
    case 'saved':
      return lastSavedAtDisplay.value
        ? t('editor.save.saved_at', { time: lastSavedAtDisplay.value })
        : t('editor.save.saved')
    default:
      // idle: no save attempt yet this session. The pill variant shows a faint
      // em-dash so it stays visually quiet; the inline variant uses an explicit
      // muted phrase per the navbar copy spec.
      if (props.guest) return t('editor.save.guest_not_saved')
      return props.variant === 'inline' ? t('editor.save.not_saved_yet') : '—'
  }
})

const isRetryableError = computed(
  () => !nonRetryableErrors.has(saveError.value),
)

const tooltipText = computed(() => {
  if (state.value !== 'error') return ''

  const messageKey = failureMessageKeys[saveError.value]
  const explanation = messageKey ? t(messageKey) : t('editor.save_errors.failure_unknown')
  return isRetryableError.value
    ? `${explanation} ${t('editor.save.retry')}`
    : explanation
})

const ariaLabel = computed(() => (
  state.value === 'error' ? `${label.value}. ${tooltipText.value}` : label.value
))

// Container shape changes per variant: pill is a bordered chip; inline drops
// the chrome and lets the surrounding context provide framing.
const containerClasses = computed(() => {
  const base = 'inline-flex select-none items-center gap-1.5 whitespace-nowrap text-xs font-medium t-fast'
  if (props.variant === 'inline') {
    return [base, inlineClasses.value]
  }
  return [base, 'rounded-full border px-2.5 py-1', pillClasses.value]
})

const pillClasses = computed(() => {
  switch (state.value) {
    case 'saving':
      return 'border-brand-100 bg-brand-50/70 text-brand-700'
    case 'saved':
      return 'border-green-100 bg-green-50/60 text-green-700'
    case 'error':
      return isRetryableError.value
        ? 'cursor-pointer border-red-200 bg-red-50/70 text-red-700 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300'
        : 'border-red-200 bg-red-50/70 text-red-700'
    default:
      return 'border-ink-100 bg-white/70 text-ink-500'
  }
})

// Inline variant: no border/background. Idle uses a muted ink tone, saved
// stays subdued, error becomes the only state that grabs attention.
const inlineClasses = computed(() => {
  switch (state.value) {
    case 'saving':
      return 'text-brand-600'
    case 'saved':
      return 'text-ink-500'
    case 'error':
      return isRetryableError.value
        ? 'cursor-pointer text-red-600 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300 rounded-md'
        : 'text-red-600'
    default:
      return 'text-ink-500'
  }
})

const dotClasses = computed(() => {
  switch (state.value) {
    case 'saving':
      return 'bg-brand-500'
    case 'saved':
      return 'bg-green-500'
    case 'error':
      return 'bg-red-500'
    default:
      return 'bg-ink-300'
  }
})
</script>
