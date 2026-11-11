<template>
  <FieldSettingsGroup
    v-if="field.type === 'payment'"
    id="type-payment"
    icon="i-heroicons-credit-card-20-solid"
    :title="$t('editor.field_options.payment_title')"
  >
    <!--
      Every control below is inert until a Stripe account is connected, and a
      column of greyed-out boxes does not say why. Lead with the reason.
    -->
    <UAlert
      v-if="!hasStripeAccount"
      icon="i-heroicons-information-circle"
      color="warning"
      variant="subtle"
      :description="$t('payment_field.connect_first')"
    />

    <select-input
      name="currency"
      :label="$t('editor.field_options.payment_currency')"
      :options="currencyList"
      :form="field"
      :required="true"
      :searchable="true"
      :disabled="!hasStripeAccount"
    />
    <MentionInput
      name="amount"
      :label="$t('editor.field_options.payment_amount')"
      native-type="number"
      dir="ltr"
      :form="field"
      :mentions="form.properties"
      :required="true"
      :disabled="!hasStripeAccount"
    />
    <MentionInput
      name="prefill_name"
      :label="$t('payment_field.name_on_card')"
      :form="field"
      :mentions="form.properties"
      :disabled="!hasStripeAccount"
    />
    <MentionInput
      name="prefill_email"
      :label="$t('payment_field.billing_email')"
      dir="ltr"
      :form="field"
      :mentions="form.properties"
      :disabled="!hasStripeAccount"
    />

    <div v-if="hasStripeAccount">
      <select-input
        name="stripe_account_id"
        :label="$t('payment_field.stripe_account')"
        :options="stripeAccounts"
        :form="field"
        :required="true"
      />
      <p class="mt-4 text-center text-sm font-semibold text-ink-500">
        {{ $t('payment_field.or') }}
      </p>
    </div>
    <UButton
      :icon="forwardIcon"
      block
      trailing
      :loading="stripeLoading"
      @click.prevent="connectStripe"
    >
      {{ $t('payment_field.connect_stripe') }}
    </UButton>
    <p v-if="crisp.isEnabled" class="text-sm text-neutral-500">
      <a
        href="#"
        class="text-neutral-500 cursor-pointer text-sm"
        @click.prevent="crisp.openHelpdeskArticle('how-to-collect-payment-svig30')"
      >
        <Icon
          name="heroicons:information-circle-16-solid"
          class="h-3 w-3 mt-1"
        />
        {{ $t('payment_field.learn_payments') }}
      </a>
    </p>
  </FieldSettingsGroup>
</template>

<script setup>
import FieldSettingsGroup from './FieldSettingsGroup.vue'
import stripeCurrencies from "~/data/stripe_currencies.json"
import { useWindowMessage, WindowMessageTypes } from '~/composables/useWindowMessage'
import { formatCurrencyDisplayName } from '~/lib/i18n/display-names.js'

const props = defineProps({
  field: {
    type: Object,
    required: true
  },
  form: {
    type: Object,
    required: true
  }
})

const crisp = useCrisp()
const { forwardIcon } = useAppDirection()
const oAuth = useOAuth()
const { data: providersData, refetch} = oAuth.providers()
const stripeLoading = ref(false)

// Setup window message listener for Stripe connection
const { listen, cleanup } = useWindowMessage()

onMounted(async () => {
  await oAuth.fetchOAuthProviders()

  if(props.field?.currency === undefined || props.field?.currency === null) {
    props.field.currency = 'USD'
  }
  if(props.field?.amount === undefined || props.field?.amount === null) {
    props.field.amount = 10
  }
  
  // Auto-select first Stripe account if none is selected
  if (!props.field.stripe_account_id && stripeAccounts.value.length > 0) {
    props.field.stripe_account_id = stripeAccounts.value[0].value
  }

  // Listen for Stripe connection message
  listen(async () => {
    await refetch()
    // Auto-select first Stripe account after refresh if one isn't already selected (or maybe always select the newest? for now, first)
    if (stripeAccounts.value.length > 0) {
      props.field.stripe_account_id = stripeAccounts.value[0].value
    }
    useAlert().success('חשבונות Stripe עודכנו.')
  }, { 
    useMessageChannel: false, 
    acknowledge: false 
  }, WindowMessageTypes.OAUTH_PROVIDER_CONNECTED)
})

onUnmounted(() => {
  // Cleanup listener (optional, as useWindowMessage handles it)
  cleanup()
})

const stripeAccounts = computed(() => (providersData.value || []).filter((item) => item.provider === 'stripe').map((item) => ({
  name: item.name + (item.email ? ' (' + item.email + ')' : ''),
  value: item.id
})))

const hasStripeAccount = computed(() => stripeAccounts.value.length > 0)

const currencyList = computed(() => {
  return stripeCurrencies.map((item) => ({
    name: formatCurrencyDisplayName(item.code),
    value: item.code
  }))
})

const connectStripe = () => {
  stripeLoading.value = true
  oAuth.connect('stripe', false, true, true)
  setTimeout(() => {
    stripeLoading.value = false
  }, 10000)
}
</script>