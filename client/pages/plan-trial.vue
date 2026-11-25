<template>
  <div class="flex flex-1 flex-col">
    <div class="flex-1 px-4 py-6 sm:px-8 md:px-10">
      <div class="mx-auto w-full max-w-2xl">
        <AppBreadcrumbs :items="breadcrumbs" />

        <h1 class="sr-only">
          {{ t('dashboard.plan_trial.offer.page_seo_title') }}
        </h1>

        <ClientOnly>
          <div
            v-if="!ready"
            class="h-56 animate-pulse rounded-2xl border border-ink-100 bg-white"
            aria-hidden="true"
          />

          <PlanTrialOfferCard
            v-else-if="state === 'offer'"
            :surface="surface"
            ignore-dismissal
            @accepted="acceptedHere = true"
          />

          <section
            v-else
            class="rounded-2xl border border-ink-100 bg-white p-5 shadow-sm sm:p-6"
            :data-testid="`plan-trial-page-${state}`"
          >
            <div class="flex items-start gap-3">
              <span
                :class="[
                  'flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl',
                  state === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-100 text-ink-600',
                ]"
                aria-hidden="true"
              >
                <UIcon
                  :name="state === 'active' ? 'i-heroicons-check-circle' : state === 'no_form' ? 'i-lucide-file-plus' : 'i-lucide-calendar-days'"
                  class="h-5 w-5"
                />
              </span>
              <div class="min-w-0">
                <h2 class="text-base font-semibold text-ink-900 text-pretty">
                  {{ stateTitle }}
                </h2>
                <p class="mt-1 max-w-[65ch] text-sm leading-6 text-ink-600">
                  {{ stateBody }}
                </p>
                <UButton
                  v-if="state === 'no_form'"
                  :to="{ name: 'forms-create', query: { from: 'plan_trial' } }"
                  color="primary"
                  class="mt-4"
                  :label="t('dashboard.plan_trial.offer.page_create_form')"
                  data-testid="plan-trial-page-create-form"
                />
                <UButton
                  v-else
                  :to="{ name: 'home' }"
                  color="neutral"
                  variant="outline"
                  class="mt-4"
                  :label="t('dashboard.plan_trial.offer.page_home')"
                />
              </div>
            </div>
          </section>
        </ClientOnly>
      </div>
    </div>
  </div>
</template>

<script setup>
import { authApi } from '~/api/auth'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import PlanTrialOfferCard from '~/components/dashboard/PlanTrialOfferCard.vue'
import { usePlanTrial } from '~/composables/usePlanTrial'
import { usePlanTrialOffer } from '~/composables/usePlanTrialOffer'

/**
 * Where every "try it free" link opens: the sidebar card and the signing-quota
 * emails. The trial is started from here with one click, after the same
 * explanation the share page gives, never by following the link alone.
 */
definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

// Mirrors PlanTrialController::SURFACES, for the audit entry and analytics.
// `plan_gate` and `field_cap` start the trial in place and never link here.
const SURFACES = [
  'sidebar', 'quota_banner', 'landing', 'signer_blocked_email', 'quota_warning_email', 'quota_exhausted_email',
  'storage_blocked_email', 'storage_warning_email', 'storage_exhausted_email',
]

const { t } = useI18n()
const route = useRoute()

useOpnSeoMeta({
  title: computed(() => t('dashboard.plan_trial.offer.page_seo_title')),
})

const { dashboardCrumb } = useBreadcrumbs()
const breadcrumbs = computed(() => [dashboardCrumb(), { label: t('dashboard.plan_trial.offer.page_seo_title') }])

const surface = computed(() => {
  const value = String(route.query.surface ?? '')
  return SURFACES.includes(value) ? value : 'landing'
})

const { available, hasForm, title: offerTitle, applyUser } = usePlanTrialOffer()
const { isTrial, planName, endsAtLabel } = usePlanTrial()

// The account behind an email link can be minutes old in the cache; the
// state below is read from a fresh copy.
const ready = ref(false)
const acceptedHere = ref(false)

onMounted(() => {
  authApi.user.get()
    .then(user => applyUser(user))
    .catch(() => null)
    .finally(() => {
      ready.value = true
    })
})

const state = computed(() => {
  // The card shows its own confirmation after a yes here.
  if (acceptedHere.value) return 'offer'
  if (isTrial.value) return 'active'
  if (available.value && hasForm.value) return 'offer'
  if (available.value) return 'no_form'
  return 'unavailable'
})

const stateTitle = computed(() => {
  if (state.value === 'active') return t('dashboard.plan_trial.offer.page_active_title', { plan: planName.value })
  if (state.value === 'no_form') return offerTitle.value
  return t('dashboard.plan_trial.offer.page_unavailable_title')
})

const stateBody = computed(() => {
  if (state.value === 'active') return t('dashboard.plan_trial.offer.page_active_body', { date: endsAtLabel.value })
  if (state.value === 'no_form') return t('dashboard.plan_trial.offer.page_no_form_body')
  return t('dashboard.plan_trial.offer.page_unavailable_body')
})
</script>
