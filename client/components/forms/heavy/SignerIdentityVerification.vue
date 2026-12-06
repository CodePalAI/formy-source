<template>
  <div
    :class="ui.container({ class: props.ui?.slots?.container })"
    class="!h-auto p-4 text-start"
  >
    <p class="text-sm font-medium text-neutral-700 dark:text-neutral-200">
      {{ $t('forms.signerIdentity.title') }}
    </p>
    <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
      {{ $t('forms.signerIdentity.description') }}
    </p>

    <!-- Step 1: email -->
    <div
      v-if="step === 'email'"
      class="mt-3 space-y-2"
    >
      <label :for="emailId" class="block text-sm font-medium text-neutral-700 dark:text-neutral-200">
        {{ $t('forms.signerIdentity.emailLabel') }}
      </label>
      <UInput
        :id="emailId"
        v-model="email"
        type="email"
        autocomplete="email"
        :placeholder="$t('forms.signerIdentity.emailPlaceholder')"
        :disabled="sending"
        size="lg"
        :ui="{ base: 'min-h-11 text-lg' }"
        class="w-full"
        dir="ltr"
        @keydown.enter.prevent="sendCode"
      />
      <UButton
        color="form"
        class="min-h-11"
        block
        :loading="sending"
        :disabled="sending"
        @click="sendCode"
      >
        {{ sending ? $t('forms.signerIdentity.sending') : $t('forms.signerIdentity.sendCode') }}
      </UButton>
    </div>

    <!-- Step 2: code -->
    <div
      v-else
      class="mt-3 space-y-3"
    >
      <p class="text-sm text-neutral-600 dark:text-neutral-300">
        {{ $t('forms.signerIdentity.codeSentTo', { email }) }}
      </p>
      <div class="flex justify-center" dir="ltr" role="group" :aria-label="$t('forms.signerIdentity.codeLabel')">
        <!-- Reka takes the pin row's direction from the app's RTL config, not
             from the wrapper, and would put the first digit on the right. -->
        <UPinInput
          v-model="code"
          dir="ltr"
          :length="6"
          type="number"
          otp
          autofocus
          size="md"
          :ui="{ base: 'text-lg' }"
          class="gap-1"
          :disabled="sending || verifying"
          :highlight="!!error"
          @complete="verifyCode"
        />
      </div>
      <UButton
        color="form"
        class="min-h-11"
        block
        :loading="verifying"
        :disabled="sending || verifying || codeValue.length < 6"
        @click="verifyCode"
      >
        {{ verifying ? $t('forms.signerIdentity.verifying') : $t('forms.signerIdentity.verify') }}
      </UButton>
      <div class="flex flex-wrap items-center justify-between gap-x-3 text-sm">
        <button
          type="button"
          class="min-h-11 text-neutral-600 underline hover:text-neutral-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-neutral-300 dark:hover:text-neutral-200"
          :disabled="sending || verifying"
          @click="changeEmail"
        >
          {{ $t('forms.signerIdentity.changeEmail') }}
        </button>
        <button
          type="button"
          class="min-h-11 text-neutral-600 underline hover:text-neutral-700 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-neutral-300 dark:hover:text-neutral-200"
          :disabled="sending || verifying"
          @click="sendCode"
        >
          {{ $t('forms.signerIdentity.resend') }}
        </button>
      </div>
    </div>

    <UAlert
      v-if="error"
      class="mt-3"
      color="error"
      variant="subtle"
      :description="error"
    />
    <p
      v-else-if="info"
      class="mt-2 text-sm text-emerald-700 dark:text-emerald-400"
      role="status"
    >
      {{ info }}
    </p>
  </div>
</template>

<script setup>
import { computed, inject, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { opnFetch } from '~/composables/useOpnApi'
import { formPathSegment, isFormPathSegment } from '~/lib/forms/form-path-segment.js'
import { SIGNATURE_CEREMONY_KEY } from '~/lib/forms/composables/useSignatureCeremony.js'
import { readableMessage, readableServerMessage } from '~/lib/server-message'

/**
 * Signer identity-verification gate (email OTP). Shown inside SignatureInput
 * before the consent/sign steps when the form requires it. On success it
 * records the verified { email, token } into the signing ceremony; the token
 * is server-issued and re-validated at submission time.
 */
const props = defineProps({
  ui: { type: Object, default: () => ({}) },
})

const { t, locale } = useI18n()
const ceremony = inject(SIGNATURE_CEREMONY_KEY, null)
const emailId = useId()
let operation = 0

// Minimal container theme so the panel matches the signature pad surface even
// when no `ui` slot config is provided by the host input.
const ui = {
  container: ({ class: extra } = {}) => [
    'rounded-md border border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-900',
    extra,
  ],
}

const email = ref('')
const code = ref([])
const step = ref('email')
const sending = ref(false)
const verifying = ref(false)
const error = ref(null)
const info = ref(null)

const codeValue = computed(() => (Array.isArray(code.value) ? code.value.join('') : String(code.value || '')))

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const sendCode = () => {
  if (sending.value || verifying.value) return
  const value = email.value.trim()
  if (!EMAIL_RE.test(value)) {
    error.value = t('forms.signerIdentity.invalidEmail')
    return
  }
  const slug = ceremony?.formSlug?.value
  if (!isFormPathSegment(slug)) {
    error.value = t('forms.signerIdentity.genericError')
    return
  }

  const version = ++operation
  sending.value = true
  error.value = null
  info.value = null
  return opnFetch(`/forms/${formPathSegment(slug)}/signer-verification/request`, {
      method: 'POST',
      body: { email: value },
    }).then((res) => {
      if (version !== operation) return
      email.value = value
      step.value = 'code'
      code.value = []
      info.value = readableMessage(res?.message, { locale: locale.value })
      ceremony.record('identity_verification_sent', { email: value })
    }).catch((e) => {
      if (version !== operation) return
      error.value = readableServerMessage(e, { locale: locale.value }) ?? t('forms.signerIdentity.genericError')
    }).finally(() => {
      if (version === operation) sending.value = false
    })
}

const verifyCode = () => {
  if (sending.value || verifying.value || codeValue.value.length < 6) return
  const slug = ceremony?.formSlug?.value
  if (!isFormPathSegment(slug)) {
    error.value = t('forms.signerIdentity.genericError')
    return
  }

  const version = ++operation
  verifying.value = true
  error.value = null
  return opnFetch(`/forms/${formPathSegment(slug)}/signer-verification/confirm`, {
      method: 'POST',
      body: { email: email.value, code: codeValue.value },
    }).then((res) => {
      if (version !== operation) return
      if (typeof res?.identity_token !== 'string' || !res.identity_token.trim()) {
        throw new Error('Missing signer identity token')
      }
      ceremony.setIdentity({ email: res?.email || email.value, token: res.identity_token })
    }).catch((e) => {
      if (version !== operation) return
      error.value = readableServerMessage(e, { locale: locale.value }) ?? t('forms.signerIdentity.genericError')
      code.value = []
    }).finally(() => {
      if (version === operation) verifying.value = false
    })
}

const changeEmail = () => {
  if (sending.value || verifying.value) return
  step.value = 'email'
  code.value = []
  error.value = null
  info.value = null
}

watch(() => ceremony?.formSlug?.value, () => {
  operation++
  sending.value = false
  verifying.value = false
  changeEmail()
})

onBeforeUnmount(() => { operation++ })
</script>
