<template>
  <!--
    A failed renewal Paddle is still retrying. The plan keeps working, so this
    is a heads-up with one way out rather than a lockout: the button opens
    Paddle's payment-method page directly, which also settles the overdue
    charge. Not a live region — it is present on load, and re-announcing it on
    every visit to the dashboard would be noise; the heading makes it findable.
  -->
  <section
    v-if="show"
    class="mb-6 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5"
    aria-labelledby="past-due-banner-title"
    data-testid="past-due-banner"
  >
    <div class="flex min-w-0 flex-1 items-start gap-3">
      <span
        class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-700"
        aria-hidden="true"
      >
        <UIcon name="i-heroicons-credit-card" class="h-5 w-5" />
      </span>
      <div class="min-w-0">
        <h2 id="past-due-banner-title" class="text-sm font-semibold text-red-950">
          {{ t('dashboard.past_due.title') }}
        </h2>
        <p class="mt-0.5 max-w-[70ch] text-sm leading-6 text-red-900">
          {{ t('dashboard.past_due.description') }}
        </p>
      </div>
    </div>
    <UButton
      :to="paymentMethodUpdateRoute"
      target="_blank"
      rel="noopener noreferrer"
      color="error"
      icon="i-heroicons-credit-card"
      class="min-h-11 flex-shrink-0 justify-center self-stretch sm:self-center"
      data-testid="past-due-banner-update"
    >
      {{ t('dashboard.past_due.cta') }}
      <span class="sr-only">{{ t('dashboard.past_due.new_tab') }}</span>
    </UButton>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { paymentMethodUpdateRoute } from '~/lib/billing/payment-method-link'

const { t } = useI18n()
const { data: user } = useAuth().user()

const show = computed(() => user.value?.has_past_due_subscription === true)
</script>
