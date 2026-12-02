<template>
  <AuthEntryScaffold
    mode="login"
    :title="t('auth.password_reset.title')"
    :subtitle="t('auth.password_reset.subtitle')"
  >
    <PasswordResetRequestForm :initial-email="initialEmail" />
  </AuthEntryScaffold>
</template>

<script setup>
import AuthEntryScaffold from '~/components/pages/auth/AuthEntryScaffold.vue'
import PasswordResetRequestForm from '~/components/pages/auth/components/PasswordResetRequestForm.vue'

const { t } = useI18n()
const route = useRoute()
const initialEmail = computed(() => typeof route.query.email === 'string' ? route.query.email : '')

definePageMeta({
  layout: 'empty',
  middleware: 'guest',
})

useOpnSeoMeta({
  title: t('auth.password_reset.title'),
  noindex: true,
})
</script>
