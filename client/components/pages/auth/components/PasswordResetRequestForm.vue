<template>
  <div>
    <template v-if="isSent">
      <div class="rounded-xl border border-green-200 bg-green-50 p-4" role="status" aria-live="polite">
        <div class="flex items-start gap-3">
          <span class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-green-100 text-green-700">
            <UIcon name="i-heroicons-envelope" class="h-5 w-5" aria-hidden="true" />
          </span>
          <div class="min-w-0">
            <h2 class="text-base font-semibold text-green-950">
              {{ t('auth.forgot_password.title_sent') }}
            </h2>
            <p class="mt-1 text-sm leading-6 text-green-900">
              {{ t('auth.forgot_password.generic_sent') }}
            </p>
          </div>
        </div>
      </div>

      <UButton
        class="mt-4 min-h-12 rounded-xl"
        block
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-path"
        :loading="form.busy"
        :disabled="form.busy || cooldownRemaining > 0"
        :label="resendLabel"
        @click="send"
      />
    </template>

    <VForm
      v-else
      form-class="auth-form flex min-w-0 flex-col"
      :form="form"
      method="POST"
      @submit.prevent="send"
    >
      <TextInput
        name="email"
        :form="form"
        :label="t('auth.forgot_password.email_label')"
        :placeholder="t('auth.forgot_password.email_placeholder')"
        native-type="email"
        autocomplete="username"
        inputmode="email"
        autocapitalize="none"
        :spellcheck="false"
        dir="ltr"
        :ui="authInputUi"
        wrapper-class="my-0 gap-1.5"
        required
      />

      <p
        v-if="generalError"
        class="auth-general-error"
        role="alert"
      >
        <UIcon name="i-heroicons-exclamation-circle" class="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
        <span>{{ generalError }}</span>
      </p>

      <UButton
        class="auth-submit"
        block
        type="submit"
        :loading="form.busy"
        :disabled="form.busy || cooldownRemaining > 0"
        :label="submitLabel"
      />
    </VForm>

    <NuxtLink
      v-if="showBackLink"
      :to="{ name: 'login' }"
      class="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-md text-sm font-semibold text-brand-700 hover:bg-brand-50 hover:text-brand-800"
    >
      <UIcon name="i-heroicons-arrow-right" class="h-4 w-4" aria-hidden="true" />
      {{ t('auth.forgot_password.back_to_login') }}
    </NuxtLink>
  </div>
</template>

<script setup>
import '~/css/auth-form.css'
import { AUTH_INPUT_UI } from '~/lib/auth/field-ui'
const props = defineProps({
  initialEmail: {
    type: String,
    default: '',
  },
  showBackLink: {
    type: Boolean,
    default: true,
  },
})

const emit = defineEmits(['sent'])
const { t } = useI18n()
const form = useForm({ email: props.initialEmail })
const isSent = ref(false)
const generalError = ref('')
const cooldownRemaining = ref(0)
let cooldownTimer = null

const authInputUi = AUTH_INPUT_UI
const resendLabel = computed(() => cooldownRemaining.value > 0
  ? t('auth.forgot_password.resend_in', { seconds: cooldownRemaining.value })
  : t('auth.forgot_password.resend'))

// A button that silently does nothing is worse than one that says why. When the
// server rate-limits us the countdown moves onto the submit button itself.
const submitLabel = computed(() => cooldownRemaining.value > 0
  ? t('auth.forgot_password.resend_in', { seconds: cooldownRemaining.value })
  : t('auth.forgot_password.submit'))

watch(() => props.initialEmail, (email) => {
  if (!isSent.value) form.email = email || ''
})

function markSent() {
  isSent.value = true
  generalError.value = ''
  startCooldown()
  emit('sent', form.email)
}

function startCooldown(seconds = 30) {
  stopCooldown()
  cooldownRemaining.value = seconds
  cooldownTimer = window.setInterval(() => {
    cooldownRemaining.value -= 1
    if (cooldownRemaining.value <= 0) stopCooldown()
  }, 1000)
}

function stopCooldown() {
  if (cooldownTimer) window.clearInterval(cooldownTimer)
  cooldownTimer = null
  cooldownRemaining.value = Math.max(0, cooldownRemaining.value)
}

function send() {
  if (!form.email || form.busy || cooldownRemaining.value > 0) return
  generalError.value = ''
  form.post('/password/email')
    .then(markSent)
    .catch((error) => {
      const status = error?.status ?? error?.statusCode ?? error?.response?.status
      const hasAccountLookupError = Boolean(
        error?.data?.email || error?.response?._data?.email,
      )
      // The API now answers every address identically, but a rolling deploy can
      // still hand back the old "no such user" 400 — which must never be shown.
      if (status === 400 || status === 404 || (hasAccountLookupError && status !== 422)) {
        markSent()
        return
      }
      if (status === 429) {
        // Say what is actually happening. "Try again" on a rate limit sends a
        // stuck user in a loop that cannot succeed.
        generalError.value = error?.data?.message
          || error?.response?._data?.message
          || t('auth.forgot_password.too_many')
        startCooldown(60)
        return
      }
      if (status !== 422) {
        generalError.value = t('auth.forgot_password.send_failed')
      }
    })
}

onUnmounted(stopCooldown)
</script>