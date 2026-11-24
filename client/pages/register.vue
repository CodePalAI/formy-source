<template>
  <AuthEntryScaffold
    mode="register"
    :title="$t('auth.register.title')"
    :subtitle="registrationOpen && intentCard ? $t('auth.register.subtitle_with_intent') : $t('auth.register.subtitle')"
    :stage="intentCard?.stage ?? null"
  >
    <template #before-form>
      <app-sumo-register class="mb-6" />
    </template>

    <template v-if="registrationOpen">
      <RegisterIntentPanel :card="intentCard" />
      <register-form />
    </template>
    <div
      v-else
      class="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-700"
    >
      {{ $t('auth.register.self_hosted_disabled') }}
    </div>
  </AuthEntryScaffold>
</template>

<script setup>
import AuthEntryScaffold from "~/components/pages/auth/AuthEntryScaffold.vue"
import RegisterForm from "~/components/pages/auth/components/RegisterForm.vue"
import RegisterIntentPanel from "~/components/pages/auth/components/RegisterIntentPanel.vue"
import AppSumoRegister from "~/components/vendor/appsumo/AppSumoRegister.vue"
import { getCrawlableNoindexRobots } from "~/lib/seo/indexability-contract.js"

const { t } = useI18n()
const route = useRoute()
const isInvited = computed(() => route.query?.email && route.query?.invite_token)
const selfHosted = useFeatureFlagRef('self_hosted', false)
const publicRegistration = useFeatureFlagRef('allow_public_registration', false)
const registrationOpen = computed(() => !selfHosted.value || publicRegistration.value || Boolean(isInvited.value))
const intentCard = useRegisterIntentCard(useRegisterIntent())

useOpnSeoMeta({
  title: t('auth.register.seo_title'),
  robots: getCrawlableNoindexRobots('/register'),
})

definePageMeta({
  layout: "empty",
  middleware: ["self-hosted", "guest"]
})

defineRouteRules({
  swr: 3600,
})
</script>
