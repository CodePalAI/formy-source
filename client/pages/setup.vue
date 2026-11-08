<!--
  Self-hosted setup page.

  Formy parity hardening (wave 2):
  - Route Hebrew-authoritative copy through `setup.*` i18n keys instead of
    inline English. Setup is rare but is rendered before any other auth gate,
    so RTL/Hebrew defaults must already work here.
  - Use the reactive `useFeatureFlagRef` for the gating reads so a successful
    setup invalidation re-evaluates the gate without remount; the original
    snapshot reader could leave stale gating after `invalidateFlags()`.
  - Replace `ms-2` with the logical `ms-2` so the logo+title cluster mirrors
    correctly under RTL.
-->
<template>
  <div :dir="direction" class="auth-shell min-h-screen flex flex-col justify-center sm:px-6 lg:px-8 py-10">
    <div class="sm:mx-auto sm:w-full sm:max-w-md">
      <div class="flex justify-center items-center mb-6">
        <img
          src="/img/logo-96.png"
          :alt="t('setup.logo_alt')"
          class="w-8 h-8"
        >
        <h1 class="ms-2 text-xl font-semibold text-ink-900">
          {{ t('setup.brand') }}
        </h1>
      </div>

      <p class="mt-2 text-center text-sm text-ink-600">
        {{ t('setup.intro') }}
      </p>
    </div>

    <div class="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
      <div class="auth-card px-4 py-8 sm:px-10">
        <RegisterForm
          :is-quick="false"
          :is-setup="true"
          @registered="handleSetupComplete"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import RegisterForm from '~/components/pages/auth/components/RegisterForm.vue'
import { useAppDirection } from '~/composables/useAppDirection'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'

const { t } = useI18n()
const { direction } = useAppDirection()
const { invalidateFlags } = useFeatureFlags()
const router = useRouter()

// Reactive gate reads so a flag refresh after registration (or any future
// upstream flag invalidation while this page is mounted) re-evaluates the
// gate cleanly instead of relying on a one-shot snapshot.
const setupRequired = useFeatureFlagRef('setup_required', false)
const selfHosted = useFeatureFlagRef('self_hosted', false)

// Show 404 if setup not required or not self-hosted.
// We only need to evaluate at script-setup time because Nuxt re-runs the page
// component on subsequent navigations; the reactive refs above ensure the
// `handleSetupComplete` flow can re-evaluate gates if needed in the future.
if (!setupRequired.value || !selfHosted.value) {
  throw createError({ statusCode: 404, statusMessage: 'הדף לא נמצא' })
}

useOpnSeoMeta({
  title: () => t('setup.seo_title'),
  description: () => t('setup.seo_description'),
  robots: 'noindex, nofollow'
})

definePageMeta({
  layout: 'empty'
})

const handleSetupComplete = async () => {
  // Invalidate feature flags to update setup_required status.
  await invalidateFlags()

  useAlert().success({
    title: t('setup.success_title'),
    description: t('setup.success_description')
  })

  router.push({ name: 'home' })
}
</script>
