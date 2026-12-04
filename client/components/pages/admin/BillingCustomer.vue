<template>
  <AdminCard
    v-if="props.user.paddle_id"
    :title="$t('admin.billing_customer.title')"
    icon="heroicons:credit-card-16-solid"
  >
    <p class="text-xs text-neutral-500">
      {{ $t('admin.billing_customer.intro') }}
    </p>
    <div
      v-if="loading"
      class="text-neutral-600 dark:text-neutral-400"
    >
      <Loader class="h-6 w-6 mx-auto m-10" />
    </div>
    <form
      v-else
      class="mt-6 space-y-6 flex flex-col justify-between"
      @submit.prevent="updateBillingCustomer"
    >
      <UAlert
        v-if="paddleUnavailable"
        color="warning"
        variant="subtle"
        icon="heroicons:exclamation-triangle"
        :description="$t('admin.billing_customer.paddle_unavailable')"
      />
      <UAlert
        v-else-if="!customerLoaded"
        color="error"
        variant="subtle"
        icon="heroicons:exclamation-circle"
        :description="$t('admin.billing_customer.load_failed')"
      />
      <div class="space-y-4">
        <TextInput
          name="billing_name"
          :form="form"
          :label="$t('admin.billing_customer.billing_name')"
          :required="true"
          :placeholder="$t('admin.billing_customer.billing_name')"
          :disabled="!customerLoaded"
        />
        <TextInput
          name="billing_email"
          :form="form"
          :label="$t('admin.billing_customer.billing_email')"
          native-type="email"
          :required="true"
          :placeholder="$t('admin.billing_customer.billing_email')"
          :disabled="!customerLoaded"
        />
        <UButton
          :loading="form.busy"
          type="submit"
          block
          :disabled="!customerLoaded"
          :label="$t('admin.billing_customer.update')"
        />
      </div>
    </form>
  </AdminCard>
</template>

<script setup>
import { adminApi } from '~/api/admin'

const props = defineProps({
    user: { type: Object, required: true }
})

const { t } = useI18n()

const loading = ref(false)
const customerLoaded = ref(false)
const paddleUnavailable = ref(false)
const form = useForm({
    billing_name: '',
    billing_email: '',
    user_id: props.user.id
})

onMounted(() => {
  if (!props.user.paddle_id) return
    loading.value = true
    adminApi.billing.getCustomer(props.user.id).then(data => {
        loading.value = false
        customerLoaded.value = true
        paddleUnavailable.value = Boolean(data.paddle_unavailable)
        form.billing_name = data.billing_name || ''
        form.billing_email = data.billing_email || ''
    }).catch(() => {
        loading.value = false
        customerLoaded.value = false
        paddleUnavailable.value = false
    })
})

const updateBillingCustomer = () => {
    form.patch('/moderator/billing/customer')
        .then(async (data) => {
            useAlert().success(data.message)
        })
        .catch((error) => {
            useAlert().error(error.data?.message ?? t('admin.billing_customer.load_failed'))
        })
}
</script>
