<template>
  <section class="relative">
    <div class="px-4 mx-auto max-w-7xl sm:px-6 lg:px-8">
      <div class="max-w-5xl mx-auto bg-white shadow-xl rounded-3xl ring-1 ring-neutral-200 lg:flex isolate">
        <div class="p-8 sm:p-8 lg:flex-auto">
          <h3 class="text-3xl font-semibold tracking-tight text-brand-600">
            {{ t('pricing.enterprise_plan.title') }}
          </h3>
          <p class="mt-2 text-base font-medium leading-7 text-neutral-600">
            {{ t('pricing.enterprise_plan.description') }}
          </p>
          <div class="flex items-center mt-6 gap-x-4">
            <h4 class="flex-none text-sm font-semibold leading-6 tracking-widest text-neutral-400 uppercase">
              {{ t('pricing.enterprise_plan.included_label') }}
            </h4>
            <div class="flex-auto h-px bg-neutral-200" />
          </div>
          <ul
            role="list"
            class="grid grid-cols-1 gap-4 mt-4 text-sm font-medium leading-6 text-neutral-900 sm:grid-cols-2 sm:gap-x-6 sm:gap-y-2"
          >
            <li class="flex gap-x-3">
              <svg
                aria-hidden="true"
                class="w-5 h-5 shrink-0 stroke-brand-600"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M20 6L9 17L4 12"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              {{ t('pricing.enterprise_plan.features.everything_in_pro') }}
            </li>
            <li class="flex gap-x-3">
              <svg
                aria-hidden="true"
                class="w-5 h-5 shrink-0 stroke-brand-600"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M20 6L9 17L4 12"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              {{ t('pricing.enterprise_plan.features.self_hosted') }}
            </li>
            <li class="flex gap-x-3">
              <svg
                aria-hidden="true"
                class="w-5 h-5 shrink-0 stroke-brand-600"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M20 6L9 17L4 12"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              {{ t('pricing.enterprise_plan.features.priority_support') }}
            </li>
            <li class="flex gap-x-3">
              <svg
                aria-hidden="true"
                class="w-5 h-5 shrink-0 stroke-brand-600"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M20 6L9 17L4 12"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              {{ t('pricing.enterprise_plan.features.invoice_payment') }}
            </li>
            <li class="flex gap-x-3">
              <svg
                aria-hidden="true"
                class="w-5 h-5 shrink-0 stroke-brand-600"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M20 6L9 17L4 12"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              {{ t('pricing.enterprise_plan.features.saml_sso') }}
            </li>
            <li class="flex gap-x-3">
              <svg
                aria-hidden="true"
                class="w-5 h-5 shrink-0 stroke-brand-600"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M20 6L9 17L4 12"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              {{ t('pricing.enterprise_plan.features.security_audits') }}
            </li>
            <li class="flex gap-x-3">
              <svg
                aria-hidden="true"
                class="w-5 h-5 shrink-0 stroke-brand-600"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M20 6L9 17L4 12"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              {{ t('pricing.enterprise_plan.features.two_factor_auth') }}
            </li>
            <li class="flex gap-x-3">
              <Icon
                class="w-5 h-5 shrink-0 text-brand-600"
                name="i-heroicons-users-16-solid"
              />
              {{ t('pricing.enterprise_plan.features.unlimited_users') }}
            </li>
          </ul>
        </div>
        <div class="p-2 -mt-2 flex-col lg:mt-0 lg:w-full lg:max-w-md lg:flex-shrink-0">
          <div class="grow h-full py-10 text-center rounded-2xl bg-neutral-50 ring-1 ring-inset ring-neutral-900/5 lg:flex lg:flex-col lg:justify-center lg:py-12">
            <div class="max-w-xs px-8 mx-auto space-y-6">
              <div
                v-if="hasEnterprisePrice"
                class="flex items-center justify-center mb-10"
              >
                <monthly-yearly-selector
                  v-model="isYearly"
                />
              </div>
              <p class="flex flex-col items-center">
                <span
                  class="font-semibold tracking-tight text-neutral-950"
                  :class="hasEnterprisePrice ? 'text-6xl' : 'text-4xl sm:text-5xl'"
                >
                  <template v-if="hasEnterprisePrice">{{ enterprisePriceLabel }}</template>
                  <template v-else>{{ t('pricing.enterprise_plan.custom_price') }}</template>
                </span>
                <span
                  v-if="hasEnterprisePrice"
                  class="text-sm font-medium leading-6 text-neutral-600"
                >
                  {{ t('pricing.enterprise_plan.starting_from') }}
                </span>
              </p>
              <div class="flex justify-center">
                <button 
                  class="v-btn py-2 px-4 bg-brand-gradient-strong hover:bg-brand-700 focus:ring-brand-500 focus:ring-offset-brand-200 text-white transition ease-in duration-200               text-center text-base font-medium focus:outline-hidden focus:ring-2 focus:ring-offset-2 rounded-lg flex items-center hover:no-underline"
                  @click="customPlanClick"
                >
                  <span class="no-underline mx-auto">{{ t('pricing.enterprise_plan.contact_cta') }}</span>
                </button>
              </div>
              <p class="text-xs font-medium leading-5 text-neutral-600">
                {{ t('pricing.enterprise_plan.note') }}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'

const { t } = useI18n()
const { enterprise, formatPlanPrice } = usePlanMatrix()

const isYearly = ref(true)
const selectedEnterprisePrice = computed(() => isYearly.value ? enterprise.value.yearly : enterprise.value.monthly)
const hasEnterprisePrice = computed(() => selectedEnterprisePrice.value !== null && selectedEnterprisePrice.value !== undefined && selectedEnterprisePrice.value !== '' && Number.isFinite(Number(selectedEnterprisePrice.value)))
const enterprisePriceLabel = computed(() => formatPlanPrice(Number(selectedEnterprisePrice.value)))

const customPlanClick = () => {
  useCrisp().contactSales(t('pricing.enterprise_plan.contact_message'))
}
</script>
