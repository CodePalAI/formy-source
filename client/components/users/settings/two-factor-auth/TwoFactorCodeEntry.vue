<template>
  <div>
    <div v-if="!useRecovery">
      <label
        :for="`${idPrefix}-code`"
        class="block text-sm font-medium text-ink-900"
      >
        הקוד מאפליקציית האימות
      </label>
      <OtpCodeInput
        :id="`${idPrefix}-code`"
        ref="codeInputRef"
        v-model="code"
        class="mt-2"
        :name="`${idPrefix}_code`"
        :invalid="!!error"
        :disabled="disabled"
        :describedby="error ? `${idPrefix}-error` : ''"
        autofocus
        @complete="emit('submit')"
      />
    </div>

    <div v-else>
      <TextInput
        :id="`${idPrefix}-recovery`"
        v-model="recoveryCode"
        :name="`${idPrefix}_recovery_code`"
        label="קוד שחזור"
        help="8 תווים, מהרשימה ששמרתם כשהפעלתם את האימות הדו-שלבי."
        autocomplete="off"
        autocapitalize="characters"
        :spellcheck="false"
        dir="ltr"
        :disabled="disabled"
        :ui="recoveryInputUi"
        @input-filled="emit('submit')"
      />
    </div>

    <p
      v-if="error"
      :id="`${idPrefix}-error`"
      role="alert"
      class="mt-3 flex items-start gap-1.5 text-sm leading-6 text-red-700 admin-dark:text-red-300"
    >
      <UIcon
        name="i-heroicons-exclamation-circle"
        class="mt-1 size-4 shrink-0"
        aria-hidden="true"
      />
      <span>{{ error }}</span>
    </p>

    <UButton
      type="button"
      variant="link"
      color="neutral"
      class="mt-3 min-h-11 px-0 underline-offset-4 hover:underline"
      :disabled="disabled"
      @click="toggleRecovery"
    >
      {{ useRecovery ? 'שימוש בקוד מאפליקציית האימות' : 'אין גישה לאפליקציה? שימוש בקוד שחזור' }}
    </UButton>
  </div>
</template>

<script setup>
defineProps({
  idPrefix: { type: String, required: true },
  error: { type: String, default: null },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['submit', 'edit'])

const code = defineModel('code', { type: String, default: '' })
const recoveryCode = defineModel('recoveryCode', { type: String, default: '' })
const useRecovery = defineModel('useRecovery', { type: Boolean, default: false })

const codeInputRef = ref(null)

const recoveryInputUi = {
  slots: {
    input: 'min-h-11 text-base font-mono uppercase tracking-wider',
  },
}

watch([code, recoveryCode], ([nextCode, nextRecovery]) => {
  if (nextCode || nextRecovery) emit('edit')
})

const toggleRecovery = () => {
  useRecovery.value = !useRecovery.value
  emit('edit')
}

const focusCode = () => {
  codeInputRef.value?.focus({ preventScroll: true })
}

defineExpose({ focusCode })
</script>
