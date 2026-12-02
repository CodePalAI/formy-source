<template>
  <div class="flex flex-1 flex-col">
    <div class="flex-1 px-4 py-6 sm:px-8 md:px-10">
      <div class="mx-auto w-full max-w-2xl">
        <AppBreadcrumbs :items="breadcrumbs" />

        <div class="flex flex-col items-center justify-center gap-4 px-2 py-16 text-center">
          <Loader v-if="!ready" class="h-8 w-8 text-brand-600" />
          <p class="max-w-md text-sm leading-6 text-ink-600" role="status">
            {{ ready ? t('signed_allowance.redirect.change') : t('signed_allowance.redirect.loading') }}
          </p>
          <UButton
            v-if="ready"
            :to="{ name: 'home' }"
            color="neutral"
            variant="outline"
            class="min-h-11"
            :label="t('signed_allowance.redirect.home')"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { useQueryClient } from '@tanstack/vue-query'
import { authApi } from '~/api/auth'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import { openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { upgradeDestination } from '~/lib/billing/signed-allowance.js'

/**
 * Where an email's "upgrade to <plan>" button lands. The email was written
 * before the click, so where it should go is decided now, from the account
 * as it is:
 *
 * - someone with nothing to change goes to checkout for that plan;
 * - a paying subscriber gets the in-app plan change with that plan
 *   preselected, because checkout refuses a second subscription;
 * - Unlimited is a conversation, so it opens the callback form.
 *
 * Attribution (`source_surface`, `gate`) travels on to whichever it is.
 */
definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const queryClient = useQueryClient()
// Initialised here, in setup, so the plan dialog can open after the account
// arrives.
useAppModals()

useOpnSeoMeta({
  title: computed(() => t('signed_allowance.redirect.seo_title')),
})

const { dashboardCrumb } = useBreadcrumbs()
const breadcrumbs = computed(() => [dashboardCrumb(), { label: t('signed_allowance.redirect.seo_title') }])

const first = value => (Array.isArray(value) ? value[0] : value)
const plan = String(first(route.query.plan) ?? '')
const sourceSurface = String(first(route.query.source_surface) ?? '') || 'email'
const gate = String(first(route.query.gate) ?? '') || null
const workspaceParam = Number(first(route.query.workspace))
const workspaceId = Number.isInteger(workspaceParam) && workspaceParam > 0 ? workspaceParam : null

const ready = ref(false)

onMounted(() => {
  authApi.user.get()
    .then((user) => {
      if (user) queryClient.setQueryData(['user'], user)
      return user
    })
    .catch(() => null)
    .then((user) => {
      const destination = upgradeDestination(plan, user)

      if (destination === 'contact') {
        return router.replace({ name: 'pricing', query: { source_surface: sourceSurface, ...(gate ? { gate } : {}) }, hash: '#org-quote' })
      }
      if (destination === 'pricing') {
        return router.replace({ name: 'pricing' })
      }
      if (destination === 'checkout') {
        return router.replace({
          name: 'redirect-checkout',
          query: { plan, source_surface: sourceSurface, ...(gate ? { gate } : {}) },
        })
      }

      ready.value = true
      openPlanLimitUpgrade({
        type: 'plan_limit',
        code: 'signed_submissions',
        feature: 'signed_submissions_limit',
        target_plan: plan,
      }, {
        workspaceId,
        sourceSurface,
        ...(gate ? { gate } : {}),
        onClose: () => router.replace({ name: 'home' }),
      })
      return null
    })
})
</script>
