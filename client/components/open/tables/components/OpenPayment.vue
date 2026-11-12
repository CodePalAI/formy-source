<template>
  <span
    v-if="value"
    class="-mb-2"
  >
    <UButton
      :to="paymentUrl"
      size="xs"
      variant="soft"
      icon="i-heroicons-credit-card-20-solid"
      trailing-icon="i-heroicons-arrow-top-right-on-square-20-solid"
      label="תשלום"
      target="_blank"
    />
  </span>
</template>

<script setup>
const props = defineProps({
  // A payment answer is the Stripe payment intent id — a `pi_…` string written
  // by PaymentInput. Declaring it as an object made every row with a payment
  // fail Vue's prop check, and would have put `[object Object]` in the URL if
  // anything had ever actually passed one.
  value: {
    type: String,
    default: null,
  },
  // Bound on every cell by the table and the card list; see OpenText.vue.
  property: {
    type: Object,
    required: false,
    default: null,
  },
})

const paymentUrl = computed(() => {
  if (!props.value) return null
  const isLocal = useRuntimeConfig().public.env === 'local'
  return `https://dashboard.stripe.com${isLocal ? '/test' : ''}/payments/${props.value}`
})
</script>
