<template>
  <BackofficeLookupPanel
    :title="t('admin.backoffice.lookup.discount_requests_title')"
    icon="i-heroicons-academic-cap"
    :count="total"
    :is-loading="loading"
    :error="error"
    :permission-denied="permissionDenied"
    :is-empty="!loading && !error && !requests.length"
    :empty-label="t('admin.backoffice.lookup.discount_requests_empty')"
    :skeleton-rows="4"
    @reload="load"
  >
    <div class="space-y-3">
      <p
        v-if="!canManage"
        class="flex items-start gap-2 rounded-md border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-950 dark:text-neutral-300"
      >
        <UIcon
          name="i-heroicons-lock-closed"
          class="mt-px size-4 shrink-0"
          aria-hidden="true"
        />
        <span>{{ t('admin.backoffice.lookup.discount_requests_readonly') }}</span>
      </p>

      <DiscountRequestReview
        v-for="request in requests"
        :key="request.id"
        :request="request"
        :can-decide="canManage"
        @updated="onUpdated"
      />

      <div v-if="hasMore" class="flex justify-center">
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          :to="`/admin/discount-requests?status=all&user_id=${userId}`"
          icon="i-heroicons-arrow-top-right-on-square"
        >
          {{ t('admin.backoffice.lookup.discount_requests_open_all') }}
        </UButton>
      </div>
    </div>
  </BackofficeLookupPanel>
</template>

<script setup>
import { adminApi } from '~/api/admin'
import DiscountRequestReview from '~/components/backoffice/discounts/DiscountRequestReview.vue'
import { isPermissionError, lookupErrorMessage } from '~/lib/backoffice/lookup.js'

const props = defineProps({
  userId: { type: [Number, String], required: true },
  canManage: { type: Boolean, default: false },
})

const { t } = useI18n()

const requests = ref([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const permissionDenied = ref(false)
let requestId = 0

const hasMore = computed(() => total.value > requests.value.length)

function load() {
  const current = ++requestId
  loading.value = true
  error.value = ''
  permissionDenied.value = false

  adminApi.discountRequests
    .list({ status: 'all', user_id: props.userId, per_page: 5 })
    .then((response) => {
      if (current !== requestId) return
      requests.value = response?.data || []
      total.value = Number(response?.meta?.total ?? requests.value.length)
    })
    .catch((requestError) => {
      if (current !== requestId) return
      requests.value = []
      total.value = 0
      permissionDenied.value = isPermissionError(requestError)
      error.value = lookupErrorMessage(requestError, t('admin.backoffice.lookup.discount_requests_error'))
    })
    .finally(() => {
      if (current === requestId) loading.value = false
    })
}

function onUpdated(updated) {
  requests.value = requests.value.map((request) => (request.id === updated.id ? updated : request))
  load()
}

watch(() => props.userId, load, { immediate: true })
</script>
