<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-md' }"
  >
    <template #header>
      <h2 class="text-lg font-semibold text-ink-900">
        יצירת קודי שחזור חדשים
      </h2>
    </template>

    <template #body>
      <p class="text-sm leading-6 text-ink-600">
        הקודים הנוכחיים יפסיקו לעבוד מיד, ותקבלו 10 קודים חדשים לשמירה. כדי לאשר שזה אתם, הזינו קוד.
      </p>
      <TwoFactorCodeEntry
        ref="entryRef"
        v-model:code="code"
        v-model:recovery-code="recoveryCode"
        v-model:use-recovery="useRecovery"
        class="mt-5"
        id-prefix="two-factor-regenerate"
        :error="error"
        :disabled="loading"
        @submit="handleSubmit"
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
          color="primary"
          class="min-h-11 justify-center"
          :loading="loading"
          :disabled="!canSubmit"
          data-testid="two-factor-regenerate-confirm"
          @click="handleSubmit"
        >
          יצירת קודים חדשים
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

const emit = defineEmits(['close', 'regenerate', 'edit'])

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

const handleSubmit = () => {
  if (props.loading || !canSubmit.value) return
  emit('regenerate', {
    code: useRecovery.value ? normalizeRecoveryCode(recoveryCode.value) : code.value,
  })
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
