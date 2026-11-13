<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-md' }"
  >
    <template #header>
      <h2 class="text-lg font-semibold text-ink-900">
        כיבוי אימות דו-שלבי
      </h2>
    </template>

    <template #body>
      <p class="text-sm leading-6 text-ink-600">
        בלי האימות הדו-שלבי, סיסמה לבדה תספיק כדי להיכנס לחשבון. כדי לאשר שזה אתם, הזינו קוד.
      </p>
      <TwoFactorCodeEntry
        ref="entryRef"
        v-model:code="code"
        v-model:recovery-code="recoveryCode"
        v-model:use-recovery="useRecovery"
        class="mt-5"
        id-prefix="two-factor-disable"
        :error="error"
        :disabled="loading"
        @submit="handleDisable"
        @edit="emit('edit')"
      />
    </template>

    <template #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <UButton
          color="neutral"
          variant="ghost"
          class="min-h-11 justify-center"
          :disabled="loading"
          @click="handleClose"
        >
          ביטול
        </UButton>
        <UButton
          color="error"
          class="min-h-11 justify-center"
          :loading="loading"
          :disabled="!canSubmit"
          data-testid="two-factor-disable-confirm"
          @click="handleDisable"
        >
          כיבוי אימות דו-שלבי
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import TwoFactorCodeEntry from './TwoFactorCodeEntry.vue'
import { isCompleteOtpCode } from '~/lib/otp-code.js'
import { isCompleteRecoveryCode, normalizeRecoveryCode } from '~/lib/recovery-code.js'

const props = defineProps({
  show: { type: Boolean, required: true },
  loading: { type: Boolean, default: false },
  error: { type: String, default: null },
})

const emit = defineEmits(['close', 'disable', 'edit'])

const isOpen = computed({
  get: () => props.show,
  set: (value) => {
    if (!value) emit('close')
  }
})

const entryRef = ref(null)
const code = ref('')
const recoveryCode = ref('')
const useRecovery = ref(false)

const canSubmit = computed(() => (useRecovery.value
  ? isCompleteRecoveryCode(recoveryCode.value)
  : isCompleteOtpCode(code.value)))

const handleDisable = () => {
  if (props.loading || !canSubmit.value) return
  emit('disable', useRecovery.value ? normalizeRecoveryCode(recoveryCode.value) : code.value)
}

const reset = () => {
  code.value = ''
  recoveryCode.value = ''
  useRecovery.value = false
}

const handleClose = () => {
  reset()
  emit('close')
}

// A rejected app code is spent; start the next attempt from an empty field.
watch(() => props.error, (error) => {
  if (!error || useRecovery.value) return
  code.value = ''
  nextTick(() => entryRef.value?.focusCode())
})

watch(() => props.show, (show) => {
  if (!show) reset()
})
</script>
