<template>
  <AuthEntryScaffold
    mode="login"
    :title="t('auth.login.title')"
    :subtitle="t('auth.login.subtitle')"
  >
    <login-form />
  </AuthEntryScaffold>
</template>

<script setup>
import AuthEntryScaffold from "~/components/pages/auth/AuthEntryScaffold.vue"
import LoginForm from "~/components/pages/auth/components/LoginForm.vue"
import { getCrawlableNoindexRobots } from "~/lib/seo/indexability-contract.js"

const { t } = useI18n()

definePageMeta({
  layout: "empty",
  middleware: "guest",
})
useOpnSeoMeta({
  title: t('auth.login.seo_title'),
  robots: getCrawlableNoindexRobots('/login'),
})
</script>
