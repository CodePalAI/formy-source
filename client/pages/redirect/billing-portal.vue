<template>
  <div class="flex flex-col items-center justify-center min-h-screen gap-4">
    <Loader class="w-8 h-8 text-brand-600" />
    <p class="text-neutral-500" role="status">
      {{ isPaymentMethodUpdate ? 'פותחים את עדכון אמצעי התשלום...' : 'מעבירים אתכם לפורטל החיוב...' }}
    </p>
  </div>
</template>

<script setup>
import { billingApi } from "~/api/billing"
import { billingPortalQuery } from "~/lib/billing/payment-method-link"

definePageMeta({
  middleware: 'auth'
})

const route = useRoute()
const intent = Array.isArray(route.query.intent) ? route.query.intent[0] : route.query.intent
const isPaymentMethodUpdate = computed(() => Boolean(billingPortalQuery(intent).intent))

onMounted(async () => {
  try {
    const { portal_url } = await billingApi.getBillingPortal({ query: billingPortalQuery(intent) })
    if (!portal_url) {
      throw new Error('No portal URL returned')
    }
    window.location.href = portal_url
  } catch (error) {
    useAlert().error(
      error?.data?.message ||
        'לא הצלחנו לפתוח את פורטל החיוב. נסו שוב, ואם הבעיה נמשכת פנו לתמיכה.'
    )
    setTimeout(() => {
      navigateTo({name: 'home'})
    }, 2000)
  }
})
</script> 