<template>
  <form
    class="auth-form auth-phone-step flex min-w-0 flex-col"
    :class="{ 'is-compact': surface === 'quick' }"
    :data-surface="surface"
    novalidate
    @submit.prevent="submit"
  >
    <AuthPhoneField
      ref="field"
      v-model="phone"
      required
      :notice="notice"
      :error="serverError"
      :disabled="busy || saved"
      :autofocus="autofocus"
      :compact="surface === 'quick'"
      enterkeyhint="done"
    />

    <p v-if="generalError" class="auth-general-error" role="alert">
      <UIcon name="i-heroicons-exclamation-circle" class="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
      <span>{{ generalError }}</span>
    </p>

    <UButton
      class="auth-submit"
      :class="{ 'is-success': saved }"
      block
      size="lg"
      type="submit"
      :loading="busy"
      :disabled="busy || saved"
      :icon="saved ? 'i-heroicons-check-circle' : undefined"
      :label="buttonLabel"
    />

    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>

    <!--
      Below the action: the message the number will receive (only when it
      really will be sent) and why we ask. On the page these are for phones;
      from lg up the desk carries them. The quick modal keeps the reasons one
      tap away so the step stays short.
    -->
    <div class="auth-phone-step-more" :class="{ 'is-phone-only': surface === 'page' }">
      <AuthWhatsAppPreview v-if="preview" :preview="preview" :variant="surface === 'quick' ? 'mini' : 'compact'" />

      <AuthPhoneReasons v-if="surface === 'page'" :welcome="Boolean(preview)" />

      <template v-else>
        <div>
          <button
            type="button"
            class="auth-phone-step-why"
            :aria-expanded="reasonsOpen ? 'true' : 'false'"
            :aria-controls="reasonsId"
            @click="reasonsOpen = !reasonsOpen"
          >
            {{ t('auth.phone_step.why_title') }}
            <UIcon
              name="i-heroicons-chevron-down"
              class="size-4 shrink-0 transition-transform duration-200"
              :class="{ 'rotate-180': reasonsOpen }"
              aria-hidden="true"
            />
          </button>
          <div v-show="reasonsOpen" :id="reasonsId" class="pt-2">
            <AuthPhoneReasons :welcome="Boolean(preview)" :titled="false" />
          </div>
        </div>

        <p class="auth-phone-step-signout">
          {{ t('auth.phone_step.signout_prompt') }}
          <button type="button" :disabled="busy || saved" @click="signOut">
            {{ t('auth.phone_step.signout') }}
          </button>
        </p>
      </template>
    </div>
  </form>
</template>

<script setup>
/**
 * The last step of a sign-up that arrived without a mobile number: one field,
 * its WhatsApp notice, one action. Shared by `/onboarding/phone` (surface
 * "page") and the quick modal (surface "quick"); the host decides where a
 * save or a sign-out leads. A hard gate: there is no skip.
 */
import { useQueryClient } from '@tanstack/vue-query'
import { authApi } from '~/api/auth'
import AuthPhoneField from './AuthPhoneField.vue'
import AuthPhoneReasons from './AuthPhoneReasons.vue'
import AuthWhatsAppPreview from './AuthWhatsAppPreview.vue'
import { noticeTextKey, welcomeNotice } from '~/lib/auth/welcome-notice'

const props = defineProps({
  surface: {
    type: String,
    default: 'page',
    validator: (value) => ['page', 'quick'].includes(value),
  },
  // The signed-in account (GET /user). Its `whatsapp_welcome_preview` decides
  // whether the welcome video is promised.
  user: { type: Object, default: null },
  autofocus: { type: Boolean, default: false },
})

const emit = defineEmits(['saved', 'sign-out'])

// Long enough to read the saved state, short enough not to feel like a wait.
const SAVED_HOLD_MS = 1100

const { t } = useI18n()
const queryClient = useQueryClient()
const { logEvent } = useAmplitude()

const field = ref(null)
const phone = ref('')
const busy = ref(false)
const saved = ref(false)
const serverError = ref('')
const generalError = ref('')
const announcement = ref('')
const reasonsOpen = ref(false)
const reasonsId = useId()

// What the visitor saw when they pressed save is what the saved state confirms,
// whatever the answer says about the account afterwards.
const sentWelcome = ref(null)
const preview = computed(() => props.user?.whatsapp_welcome_preview || null)
const welcome = computed(() => sentWelcome.value ?? Boolean(preview.value))
const smsFallback = useFeatureFlagRef('auth.welcome_sms_fallback', false)
const whatsappNotice = computed(() => welcomeNotice(welcome.value, smsFallback.value))
const notice = computed(() => t(noticeTextKey(whatsappNotice.value)))
const savedText = computed(() => t(welcome.value ? 'auth.phone_step.saved_welcome' : 'auth.phone_step.saved_contact'))
const buttonLabel = computed(() => {
  if (saved.value) return savedText.value
  if (busy.value) return t('auth.phone_step.submitting')
  return t('auth.phone_step.submit')
})

// A server message belongs to the number it judged.
watch(phone, () => {
  serverError.value = ''
  generalError.value = ''
})

let savedTimer = null

onMounted(() => {
  logEvent('phone_step_viewed', { surface: props.surface })
})

onBeforeUnmount(() => {
  if (savedTimer) clearTimeout(savedTimer)
})

const errorStatus = (error) => error?.status ?? error?.statusCode ?? error?.response?.status
const errorData = (error) => error?.data ?? error?.response?._data ?? null

function submit() {
  if (busy.value || saved.value) return
  serverError.value = ''
  generalError.value = ''

  if (!field.value?.validate({ required: true })) {
    logEvent('phone_step_failed', { surface: props.surface, reason: phone.value ? 'format' : 'required' })
    field.value?.focus()
    return
  }

  logEvent('phone_step_submitted', { surface: props.surface })
  sentWelcome.value = welcome.value
  busy.value = true
  // The field is disabled while saving, so it can only take focus back after.
  let refocus = false

  authApi.user.savePhone(phone.value, whatsappNotice.value)
    .then((user) => {
      saved.value = true
      announcement.value = savedText.value
      logEvent('phone_step_saved', { surface: props.surface })
      // The host moves on first, then the account is refreshed (the answer is
      // the GET /user body), so nothing on screen re-renders as it leaves.
      savedTimer = setTimeout(() => {
        emit('saved', user)
        if (user && typeof user === 'object') queryClient.setQueryData(['user'], user)
      }, SAVED_HOLD_MS)
    })
    .catch((error) => {
      const status = errorStatus(error)
      let reason = status ? 'server' : 'network'
      if (status === 422) {
        reason = 'validation'
        const messages = errorData(error)?.errors?.phone
        serverError.value = (Array.isArray(messages) && messages[0]) || t('auth.phone.errors.invalid')
        refocus = true
      } else if (status === 429) {
        reason = 'throttled'
        generalError.value = t('auth.phone.errors.throttled')
      } else {
        generalError.value = t('auth.phone.errors.failed')
      }
      sentWelcome.value = null
      logEvent('phone_step_failed', { surface: props.surface, reason })
    })
    .finally(() => {
      busy.value = false
      if (refocus) nextTick(() => field.value?.focus())
    })
}

function signOut() {
  logEvent('phone_step_signed_out', { surface: props.surface })
  emit('sign-out')
}

defineExpose({ focus: () => field.value?.focus() })
</script>

<style scoped>
/* The saved line is a sentence; it may take a second line rather than spill. */
.auth-phone-step :deep(.auth-submit.is-success) {
  white-space: normal;
  text-wrap: balance;
}

.auth-phone-step-more {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  margin-top: 1.75rem;
}

/* From lg up the page's desk carries the message and the reasons. */
@media (min-width: 1024px) {
  .auth-phone-step-more.is-phone-only {
    display: none;
  }
}

.auth-phone-step.is-compact .auth-phone-step-more {
  gap: 0.5rem;
  margin-top: 1.25rem;
}

.auth-phone-step-why {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  gap: 0.375rem;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-ink-800);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
}

.auth-phone-step-why:hover {
  color: var(--color-ink-950);
}

.auth-phone-step-signout {
  margin: 0;
  text-align: center;
  font-size: var(--text-sm);
  line-height: 1.25rem;
  color: var(--color-ink-600);
}

.auth-phone-step-signout button {
  display: inline-flex;
  min-height: 2.75rem;
  align-items: center;
  margin-inline-start: 0.25rem;
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-ink-900);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: var(--color-ink-300);
  text-underline-offset: 3px;
  cursor: pointer;
}

.auth-phone-step-signout button:hover:not(:disabled) {
  text-decoration-color: currentColor;
}

.auth-phone-step-signout button:disabled {
  cursor: default;
  opacity: 0.6;
}
</style>
