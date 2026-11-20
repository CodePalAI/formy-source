<template>
  <div class="flex flex-1 flex-col">
    <div class="flex-1 px-4 py-6 sm:px-8 md:px-10">
      <div class="mx-auto w-full max-w-2xl">
        <AppBreadcrumbs :items="breadcrumbs" />

        <h1 class="mt-4 text-balance text-2xl font-bold text-ink-950">
          {{ t('discount_request.page.title', { percent: view.percent }) }}
        </h1>
        <p class="mt-2 max-w-[65ch] text-pretty text-sm leading-6 text-ink-600">
          {{ t('discount_request.page.intro') }}
        </p>

        <ClientOnly>
          <div
            v-if="isLoading"
            class="mt-6 h-72 animate-pulse rounded-2xl border border-ink-100 bg-white"
            aria-hidden="true"
          />

          <section
            v-else-if="view.state === 'hidden'"
            class="mt-6 rounded-2xl border border-ink-100 bg-white p-5 sm:p-6"
            role="alert"
            data-testid="discount-request-page-unavailable"
          >
            <p class="text-sm leading-6 text-ink-700">
              {{ t('discount_request.dialog.unavailable') }}
            </p>
            <UButton
              class="mt-3 min-h-11"
              color="neutral"
              variant="outline"
              :label="t('discount_request.retry')"
              @click="refetch()"
            />
          </section>

          <template v-else>
            <DiscountEligibilityNotice
              v-if="view.state !== 'none' || !view.canSubmit"
              class="mt-6"
              variant="page"
              :enabled="true"
              :context="{ sourceSurface: 'discount_request_page' }"
            />

            <section
              v-if="view.state === 'approved'"
              class="mt-4 rounded-2xl border border-ink-100 bg-white p-5 sm:p-6"
              data-testid="discount-request-page-approved"
            >
              <h2 class="text-base font-semibold text-ink-900">
                {{ t('discount_request.page.next_title') }}
              </h2>
              <p class="mt-1 text-sm leading-6 text-ink-600">
                {{ hasSubscription ? t('discount_request.notice.approved_subscription') : t('discount_request.page.next_body') }}
              </p>
              <UButton
                v-if="!hasSubscription"
                class="mt-4 min-h-11"
                :to="{ name: 'pricing' }"
                :label="t('discount_request.page.choose_plan')"
                data-testid="discount-request-page-choose-plan"
              />
            </section>

            <section
              v-else-if="view.state === 'none' && view.canSubmit"
              class="mt-6 rounded-2xl border border-ink-100 bg-white p-5 sm:p-6"
              aria-labelledby="discount-request-form-title"
            >
              <h2
                id="discount-request-form-title"
                class="mb-4 text-base font-semibold text-ink-900"
              >
                {{ t('discount_request.page.form_title') }}
              </h2>
              <DiscountRequestForm
                :context="{ sourceSurface: 'discount_request_page' }"
                :limits="eligibility?.limits || {}"
                :retention-days="Number(eligibility?.limits?.proof_retention_days) || 30"
                @submitted="onSubmitted"
              />
            </section>
          </template>
        </ClientOnly>
      </div>
    </div>
  </div>
</template>

<script setup>
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import DiscountEligibilityNotice from '~/components/pricing/discount/DiscountEligibilityNotice.vue'
import DiscountRequestForm from '~/components/pricing/discount/DiscountRequestForm.vue'
import { useDiscountEligibility } from '~/composables/query/useDiscountEligibility'

/**
 * The nonprofit / student discount on a page of its own: where the approval
 * and rejection emails lead, where a guest lands after signing up from the
 * pricing page, and a link support can send. The dialog on the pricing and
 * checkout pages is the same form.
 */
definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t } = useI18n()
const alert = useAlert()

useOpnSeoMeta({
  title: computed(() => t('discount_request.page.seo_title')),
})
useHead({
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})

const { dashboardCrumb } = useBreadcrumbs()
const breadcrumbs = computed(() => [dashboardCrumb(), { label: t('discount_request.page.seo_title') }])

const { eligibility, view, isLoading, refetch } = useDiscountEligibility({ enabled: true })
const hasSubscription = computed(() => ['active', 'trialing'].includes(view.value.subscriptionState))

function onSubmitted(_eligibility, message) {
  alert.success(message || t('discount_request.dialog.received_title'))
}
</script>
