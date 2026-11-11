<template>
  <UButton
    v-if="!user.email_verified_at"
    variant="outline"
    icon="i-heroicons-envelope-16-solid"
    :loading="loading"
    :label="t('admin.verification_email.resend')"
    @click="resendVerificationEmail"
  />
</template>

<script setup>
import { ref } from 'vue'
import { adminApi } from '~/api/admin'

const props = defineProps({
  user: { type: Object, required: true }
})

const { t } = useI18n()
const alert = useAlert()
const loading = ref(false)

const resendVerificationEmail = () => {
  return alert.confirm(
    t('admin.verification_email.confirm', { email: props.user.email }),
    () => {
      loading.value = true
      adminApi.sendVerificationEmail({ user_id: props.user.id })
        .then((data) => {
          alert.success(data.message || t('admin.verification_email.success'))
        })
        .catch((error) => {
          alert.error(error.data?.message || t('admin.verification_email.error'))
        })
        .finally(() => {
          loading.value = false
        })
    }
  )
}
</script>
