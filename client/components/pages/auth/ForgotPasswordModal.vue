<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-md' }"
    :title="$t('auth.forgot_password.title_initial')"
    :description="$t('auth.forgot_password.description')"
  >
    <template #body>
      <PasswordResetRequestForm
        :initial-email="initialEmail"
        :show-back-link="false"
      />
    </template>

    <template #footer>
      <UButton
        block
        color="neutral"
        variant="ghost"
        icon="i-heroicons-arrow-right"
        :label="$t('auth.forgot_password.back_to_login')"
        @click="close"
      />
    </template>
  </UModal>
</template>

<script setup>
import PasswordResetRequestForm from './components/PasswordResetRequestForm.vue'

const props = defineProps({
  show: {
    type: Boolean,
    required: true,
  },
  initialEmail: {
    type: String,
    default: '',
  },
})

const emit = defineEmits(['close'])

const isOpen = computed({
  get: () => props.show,
  set(value) {
    if (!value) emit('close')
  }
})

const close = () => {
  emit("close")
}
</script>
