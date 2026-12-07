<template>
  <AdminCard
    v-if="props.user.paddle_id"
    title="מנויים"
    icon="heroicons:credit-card-16-solid"
  >
    <UTable
      :loading="loading"
      :loading-state="{ icon: 'i-heroicons-arrow-path-20-solid', label: 'טוען...' }"
      :progress="{ color: 'primary', animation: 'carousel' }"
      :empty-state="{ icon: 'i-heroicons-circle-stack-20-solid', label: 'אין פריטים.' }"
      :columns="columns"
      :data="rows"
      class="-mx-6"
    >
      <template #paddle_id-cell="{ row }">
        <a
          :href="'https://vendors.paddle.com/subscriptions-v2/' + row.original.paddle_id"
          target="_blank"
          class="text-xs select-all bg-purple-50 border-purple-200 text-purple-500 rounded-md px-2 py-1 border"
        >
          <Icon
            name="heroicons:credit-card"
            class="h-4 w-4 inline-block"
          />
          {{ row.original.paddle_id }}
        </a>
      </template>
      <template #status-cell="{ row }">
        <span
          class="text-xs select-all rounded-md px-2 py-1 border"
          :class="row.original.status == 'active' ? 'bg-green-50 border-green-200 text-green-500' : 'bg-yellow-50 border-yellow-200 text-yellow-500'"
        >
          {{ subscriptionStatusLabel(row.original.status) }}
        </span>
      </template>
      <template #plan-cell="{ row }">
        <span>{{ subscriptionPlanLabel(row.original.plan) }}</span>
      </template>
      <template #actions-cell="{ row }">
        <UButton
          v-if="['active', 'trialing'].includes(row.original.status) && !row.original.canceled_at"
          color="error"
          variant="outline"
          size="sm"
          icon="heroicons:trash-16-solid"
          @click="openCancelSubscriptionModal(row.original)"
        />
      </template>
    </UTable>
    <div
      v-if="subscriptions?.length > pageCount"
      class="flex justify-end px-3 py-3.5 border-t border-neutral-200 dark:border-neutral-700"
    >
      <UPagination
        v-model:page="page"
        :items-per-page="pageCount"
        :total="subscriptions.length"
      />
    </div>

    <UModal
      v-model:open="showCancelSubscriptionModal"
      :ui="{ content: 'sm:max-w-lg' }"
      title="ביטול מנוי"
    >
      <template #body>
        <form @submit.prevent="askCancel">
            <p class="text-xs text-neutral-500">
              במצב אידיאלי לקוחות מבטלים את המנוי בעצמם דרך הממשק. אם אתם מבטלים עבורם, נא לציין סיבה ברורה.
            </p>
            <div class="mt-4">
              <TextInput
                name="cancellation_reason"
                :form="form"
                label="סיבת הביטול"
                native-type="reason"
                :required="true"
                help="נא לציין סיבה ברורה לביטול המנוי. הסיבה תישמר לצורכי תיעוד עתידי."
              />

              <UButton
                class="mt-4"
                :loading="form.busy"
                type="submit"
                block
                icon="heroicons:exclamation-triangle-16-solid"
                label="ביטול המנוי עכשיו"
              />
            </div>
          </form>
        </template>
    </UModal>

  </AdminCard>
</template>

<script setup>
import { adminApi } from '~/api/admin'

const props = defineProps({
  user: { type: Object, required: true }
})

const { t } = useI18n()
const loading = ref(true)
const subscriptions = ref([])
const page = ref(1)
const pageCount = 5

const rows = computed(() => {
  return subscriptions.value.slice((page.value - 1) * pageCount, (page.value) * pageCount)
})
onMounted(() => {
    getSubscriptions()
})

const getSubscriptions = () => {
    if (!props.user.paddle_id) return
    loading.value = true
    adminApi.billing.getSubscriptions(props.user.id).then(data => {
        loading.value = false
        subscriptions.value = data.subscriptions
    }).catch(error => {
        useAlert().error(error.data.message)

        loading.value = false
    })
}


const columns = [{
    accessorKey: 'id',
    header: 'מזהה'
}, {
    accessorKey: 'paddle_id',
    header: 'מזהה Paddle'
}, {
    accessorKey: 'name',
    header: 'שם',
    sortable: true
}, {
    accessorKey: 'creation_date',
    header: 'תאריך יצירה',
    sortable: true
}, {
    accessorKey: 'plan',
    header: 'מסלול',
    sortable: true,
    direction: 'desc'
}, {
    accessorKey: 'status',
    header: 'סטטוס'
},{
    accessorKey: 'canceled_at',
    header: 'בוטל בתאריך'
}, {
    accessorKey: 'actions',
    header: '',
}]

const subscriptionStatusLabels = computed(() => ({
  active: t('admin.backoffice.subscriptions.status_active'),
  trialing: t('admin.backoffice.subscriptions.status_trialing'),
  past_due: t('admin.backoffice.subscriptions.status_past_due'),
  paused: t('admin.backoffice.subscriptions.status_paused'),
  canceled: t('admin.backoffice.subscriptions.status_canceled'),
}))

const subscriptionPlanLabels = computed(() => ({
  default: t('admin.backoffice.subscriptions.plan_default'),
  pro: t('admin.backoffice.subscriptions.plan_default'),
  free: t('admin.backoffice.subscriptions.plan_free'),
  enterprise: t('admin.backoffice.subscriptions.plan_enterprise'),
}))

function subscriptionStatusLabel(status) {
  return subscriptionStatusLabels.value[status] || status
}

function subscriptionPlanLabel(plan) {
  return subscriptionPlanLabels.value[plan] || plan
}

const showCancelSubscriptionModal = ref(false)
const alert = useAlert()
const form = useForm({
  user_id: props.user.id,
  subscription_id: null,
  cancellation_reason: null
})

watch(showCancelSubscriptionModal, (value) => {
  if (!value) {
    form.subscription_id = null
    form.cancellation_reason = null
  }
})

const openCancelSubscriptionModal = (subscription) => {
  form.subscription_id = subscription.id
  showCancelSubscriptionModal.value = true
}

const askCancel = () => {
  alert.confirm('האם לבטל את המנוי של המשתמש הזה?', cancelSubscription)
}

const cancelSubscription = () => {
  if (!props.user.paddle_id) return
  form
    .patch('/moderator/cancellation-subscription')
    .then(async (data) => {
      alert.success(data.message)
      showCancelSubscriptionModal.value = false
      getSubscriptions()
    })
    .catch((error) => {
      alert.error(error.data?.message || 'לא הצלחנו לבטל את המנוי.')
    })
}

</script>
