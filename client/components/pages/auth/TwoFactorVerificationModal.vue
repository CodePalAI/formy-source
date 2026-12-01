<template>
  <UModal
    :open="isOpen"
    :ui="{ content: 'sm:max-w-md' }"
    :dismissible="true"
    @close="handleCancel"
  >
    <template #header>
      <div class="flex items-center gap-3">
        <span class="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
          <UIcon name="i-heroicons-shield-check" class="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 class="text-lg font-semibold text-ink-950">{{ t('auth.login.two_factor_title') }}</h2>
          <p class="mt-0.5 text-sm text-ink-500">{{ t('auth.login.two_factor_subtitle') }}</p>
        </div>
      </div>
    </template>

    <template #body>
      <div>
        <div
          v-if="!showRecoveryCode"
          class="flex justify-center py-2"
        >
          <OtpCodeInput
            ref="codeInputRef"
            v-model="code"
            name="two_factor_code"
            autofocus
            clipboard-autofill
            :disabled="verifying"
            :invalid="!!error && hasAttemptedVerification"
            :aria-label="t('auth.login.two_factor_code')"
            @complete="handleComplete"
          />
        </div>

        <div v-else>
          <TextInput
            v-model="recoveryCode"
            name="recovery_code"
            :label="t('auth.login.two_factor_recovery_code')"
            :placeholder="t('auth.login.two_factor_recovery_placeholder')"
            autocomplete="one-time-code"
            autocapitalize="none"
            :spellcheck="false"
            dir="ltr"
            :ui="authInputUi"
            @keydown.enter.prevent="verifyRecoveryCode"
          />
          <UButton
            class="mt-3 min-h-11 rounded-lg"
            block
            :loading="verifying"
            :disabled="verifying || !recoveryCode.trim()"
            :label="t('auth.login.two_factor_verify_recovery')"
            @click="verifyRecoveryCode"
          />
        </div>

        <div v-if="error && hasAttemptedVerification" class="mt-4" role="alert" aria-live="polite">
          <UAlert
            color="error"
            variant="subtle"
            icon="i-heroicons-exclamation-triangle"
            :description="error"
          />
        </div>

        <div class="mt-5 text-center">
          <UButton
            variant="link"
            size="sm"
            color="neutral"
            :disabled="verifying"
            @click="showRecoveryCode = !showRecoveryCode"
          >
            {{ showRecoveryCode
              ? t('auth.login.two_factor_use_code')
              : t('auth.login.two_factor_recovery') }}
          </UButton>
        </div>
      </div>
    </template>

    <template #footer>
      <UButton
        block
        color="neutral"
        variant="ghost"
        :disabled="verifying"
        :label="t('auth.login.two_factor_cancel')"
        @click="handleCancel"
      />
    </template>
  </UModal>
</template>

<script setup>
import { authApi } from '~/api/auth'
import { isCompleteOtpCode } from '~/lib/otp-code.js'
import { isCompleteRecoveryCode, normalizeRecoveryCode } from '~/lib/recovery-code.js'

const props = defineProps({
  show: { type: Boolean, required: true },
  pendingAuthToken: { type: String, default: null },
})

const emit = defineEmits(['verified', 'cancel'])
const { t } = useI18n()

const isOpen = computed(() => props.show && !!props.pendingAuthToken)

const code = ref('')
const codeInputRef = ref(null)
const recoveryCode = ref('')
const showRecoveryCode = ref(false)
const verifying = ref(false)
const error = ref(null)
const hasAttemptedVerification = ref(false)
const authInputUi = {
  slots: {
    input: 'min-h-12 text-base uppercase',
  },
}

// Clear error and reset state when modal opens
watch(() => props.show, (isShowing) => {
  if (isShowing) {
    error.value = null
    code.value = ''
    recoveryCode.value = ''
    showRecoveryCode.value = false
    verifying.value = false
    hasAttemptedVerification.value = false
  }
}, { immediate: true })

// Typing a new code clears the last attempt's error.
watch(code, (value) => {
  if (error.value && hasAttemptedVerification.value && value && value.length < 6) {
    error.value = null
  }
})

const handleComplete = (value) => {
  if (verifying.value) return Promise.resolve(false)
  return verifyCode(value)
}

const verifyCode = (codeValue, { recovery = false } = {}) => {
  const normalizedCode = recovery
    ? normalizeRecoveryCode(codeValue)
    : String(codeValue || '').trim()
  const isValid = recovery
    ? isCompleteRecoveryCode(normalizedCode)
    : isCompleteOtpCode(normalizedCode)

  if (!isValid) {
    hasAttemptedVerification.value = true
    error.value = recovery
      ? t('auth.login.two_factor_recovery_invalid')
      : t('auth.login.two_factor_code_invalid')
    return Promise.resolve(false)
  }

  if (!props.pendingAuthToken) {
    hasAttemptedVerification.value = true
    error.value = t('auth.login.two_factor_expired')
    return Promise.resolve(false)
  }

  verifying.value = true
  error.value = null
  hasAttemptedVerification.value = true

  return authApi.twoFactor.verify({
      pending_auth_token: props.pendingAuthToken,
      code: normalizedCode,
    })
    .then((response) => {
    emit('verified', response)
      return true
    })
    .catch((err) => {
      error.value = err.response?._data?.message
        || err.response?._data?.errors?.code?.[0]
        || err.data?.message
        || err.data?.errors?.code?.[0]
        || t('auth.login.two_factor_network_error')
      if (recovery) {
        recoveryCode.value = ''
      } else {
        code.value = ''
        nextTick(() => codeInputRef.value?.focus({ preventScroll: true }))
      }
      return false
    })
    .finally(() => {
      verifying.value = false
    })
}

const verifyRecoveryCode = () => {
  return verifyCode(recoveryCode.value, { recovery: true })
}

const handleCancel = () => {
  code.value = ''
  recoveryCode.value = ''
  showRecoveryCode.value = false
  error.value = null
  emit('cancel')
}
</script>

