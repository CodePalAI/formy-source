<template>
  <VForm ref="formElement" class="space-y-4" aria-labelledby="mcp-verification-title" submit-on-enter @submit.prevent="submit('approve')">
    <h2 id="mcp-verification-title" class="text-base font-semibold text-ink-950">{{ t('mcp.approval.verification_title') }}</h2>
    <p class="text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.verification_help') }}</p>
    <p class="text-sm leading-relaxed text-ink-600">{{ t('mcp.approval.passwordless_help') }}</p>
    <CheckboxInput
      v-model="confirmed"
      name="mcp-operation-confirmation"
      :label="t('mcp.approval.confirm_exact_operation')"
      :disabled="!!pending || locked"
      wrapper-class="mb-0 min-h-11"
    />
    <AuthPasswordInput
      :key="inputGeneration"
      v-model="password"
      name="mcp-current-password"
      :label="t('mcp.approval.password')"
      autocomplete="current-password"
      :max-char-limit="1024"
      :show-char-limit="false"
      :disabled="!!pending || locked"
      :required="!locked"
      :spellcheck="false"
      autocapitalize="none"
      dir="ltr"
    />
    <TextInput
      v-if="verification.two_factor_required"
      v-model="twoFactorCode"
      name="mcp-current-two-factor"
      :label="t('mcp.approval.two_factor')"
      :help="t('mcp.approval.two_factor_help')"
      autocomplete="one-time-code"
      :max-char-limit="8"
      :show-char-limit="false"
      :disabled="!!pending || locked"
      :required="!locked"
      :spellcheck="false"
      autocapitalize="none"
      pattern="(?:[0-9]{6}|[A-Za-z0-9]{8})"
      dir="ltr"
    />
    <p class="text-xs leading-relaxed text-ink-500">{{ t('mcp.approval.inputs_cleared') }}</p>
    <p class="text-xs leading-relaxed text-ink-500">{{ t('mcp.approval.attempts_help') }}</p>
    <div class="flex flex-col gap-3 border-t border-ink-100 pt-5 sm:flex-row">
      <UButton
        type="submit"
        class="min-h-11 justify-center"
        :disabled="!!pending || locked || !confirmed || !password || (verification.two_factor_required && !validCode)"
        :loading="pending === 'approve'"
        :label="t('mcp.approval.approve')"
      />
      <UButton
        type="button"
        color="neutral"
        variant="outline"
        class="min-h-11 justify-center sm:ms-auto"
        :disabled="!!pending"
        :loading="pending === 'deny'"
        :label="t('mcp.approval.deny')"
        @click="submit('deny')"
      />
    </div>
  </VForm>
</template>

<script setup>
import VForm from '~/components/forms/core/VForm.vue'
import CheckboxInput from '~/components/forms/core/CheckboxInput.vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import AuthPasswordInput from '~/components/pages/auth/components/AuthPasswordInput.vue'
import { isMcpVerificationCode } from '~/lib/mcp/approval-contracts.js'

const props = defineProps({
  verification: { type: Object, required: true },
  pending: { type: String, default: null },
  locked: { type: Boolean, default: false },
})
const emit = defineEmits(['decision'])
const { t } = useI18n()
const password = ref('')
const twoFactorCode = ref('')
const confirmed = ref(false)
const inputGeneration = ref(0)
const formElement = ref(null)
const validCode = computed(() => isMcpVerificationCode(twoFactorCode.value))

function clear() {
  password.value = ''
  twoFactorCode.value = ''
  confirmed.value = false
  formElement.value?.$el?.reset()
  inputGeneration.value += 1
}

function submit(decision) {
  if (props.pending || (decision === 'approve' && (props.locked || !confirmed.value))) return
  const verification = decision === 'approve'
    ? { password: password.value, ...(props.verification.two_factor_required ? { two_factor_code: twoFactorCode.value } : {}) }
    : {}
  clear()
  emit('decision', decision, verification)
  delete verification.password
  delete verification.two_factor_code
}

onMounted(() => window.addEventListener('pagehide', clear))
onBeforeUnmount(() => {
  clear()
  window.removeEventListener('pagehide', clear)
})
</script>
