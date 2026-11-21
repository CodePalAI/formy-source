<template>
  <div class="space-y-4">
    <BackofficeListShell
      :title="t('admin.backoffice.discount_requests.title')"
      :description="t('admin.backoffice.discount_requests.description')"
      :data="data"
      :is-loading="loading"
      :is-fetching="fetching"
      :is-filtered="isFiltered"
      :per-page="filters.per_page"
      :error="error"
      :segments="segments"
      :segment-filters="filters"
      :auto-refresh="false"
      :show-clear-filters="true"
      @update:page="(page) => (filters.page = page)"
      @update:per-page="(size) => (filters.per_page = size)"
      @apply-segment="applySegment"
      @refresh="load"
      @clear-filters="reset"
    >
      <template #actions>
        <UBadge
          :color="pendingCount ? 'warning' : 'neutral'"
          variant="subtle"
          icon="i-heroicons-inbox-arrow-down"
        >
          {{ t('admin.backoffice.discount_requests.pending_badge', { count: pendingCount }, pendingCount) }}
        </UBadge>
      </template>

      <template #controls>
        <UTooltip :text="t('admin.backoffice.list.refresh')">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-heroicons-arrow-path"
            :loading="fetching"
            :aria-label="t('admin.backoffice.list.refresh')"
            data-testid="backoffice-refresh"
            data-backoffice-action="refresh"
            @click="load"
          />
        </UTooltip>
      </template>

      <template #filters>
        <USelect
          v-model="filters.status"
          :items="statusOptions"
          :aria-label="t('admin.backoffice.discount_requests.filter_status')"
          class="min-w-44"
        />
      </template>

      <template #toolbar>
        <div class="space-y-2">
          <p
            class="flex items-start gap-2 text-xs text-neutral-500"
            data-testid="discount-retention-note"
          >
            <UIcon
              name="i-heroicons-archive-box"
              class="mt-px size-4 shrink-0"
              aria-hidden="true"
            />
            <span>{{ retentionNote }}</span>
          </p>
          <p
            class="sr-only"
            role="status"
            aria-live="polite"
          >
            {{ refreshAnnouncement }}
          </p>
        </div>
      </template>

      <template #table="{ rows }">
        <div class="space-y-3 p-2 sm:p-3">
          <DiscountRequestReview
            v-for="row in rows"
            :key="row.id"
            :request="row"
            :highlight="String(row.id) === highlightedRequest"
            @updated="onRowUpdated"
          />
        </div>
      </template>
    </BackofficeListShell>
  </div>
</template>

<script setup>
import { adminApi } from '~/api/admin'
import DiscountRequestReview from '~/components/backoffice/discounts/DiscountRequestReview.vue'
import {
  DISCOUNT_REQUEST_STATUS_OPTIONS,
  parseRequestQueryParam,
} from '~/lib/backoffice/discount-requests.js'
import { lookupErrorMessage } from '~/lib/backoffice/lookup.js'

/**
 * Page components must render one root element; the admin wrapper animates tab
 * transitions in out-in mode and fragment roots leave the console blank.
 */
definePageMeta({
  middleware: 'moderator',
  layout: 'dashboard',
})

const { t } = useI18n()
const route = useRoute()

useOpnSeoMeta({
  title: t('admin.backoffice.discount_requests.title'),
})

const defaultFilters = {
  status: 'pending',
  user_id: '',
  page: 1,
  per_page: 25,
}

const { filters, params, isFiltered, reset } = useBackofficeFilters(defaultFilters, {
  debounceKeys: [],
})

if (parseRequestQueryParam(route.query.request) && !route.query.status) {
  filters.status = 'all'
}

const data = ref(null)
const loading = ref(false)
const fetching = ref(false)
const error = ref(null)
const refreshAnnouncement = ref('')
let requestId = 0

const highlightedRequest = computed(() => parseRequestQueryParam(route.query.request))
const pendingCount = computed(() => Number(data.value?.counts?.pending || 0))
const retentionDays = computed(() => Number(data.value?.retention_days || 0))
const retentionNote = computed(() => t('admin.backoffice.discount_requests.retention_note', {
  count: retentionDays.value,
}, retentionDays.value))

const statusOptions = computed(() => DISCOUNT_REQUEST_STATUS_OPTIONS.map((status) => ({
  label: t(`admin.backoffice.discount_requests.filter_${status}`),
  value: status,
})))

const segments = computed(() => [
  {
    id: 'pending',
    label: t('admin.backoffice.discount_requests.segment_pending'),
    icon: 'i-heroicons-inbox-arrow-down',
    patch: { status: 'pending' },
  },
  {
    id: 'approved',
    label: t('admin.backoffice.discount_requests.segment_approved'),
    icon: 'i-heroicons-check-circle',
    patch: { status: 'approved' },
  },
  {
    id: 'all',
    label: t('admin.backoffice.discount_requests.segment_all'),
    icon: 'i-heroicons-clock',
    patch: { status: 'all' },
  },
])

watch(params, load, { immediate: true, deep: true })
watch(highlightedRequest, () => nextTick(scrollToHighlighted), { immediate: true })

function load() {
  const current = ++requestId
  const hasData = Boolean(data.value)
  loading.value = !hasData
  fetching.value = hasData
  error.value = null

  adminApi.discountRequests
    .list(params.value)
    .then((response) => {
      if (current !== requestId) return
      data.value = normalizePage(response)
      refreshAnnouncement.value = t('admin.backoffice.discount_requests.refresh_announcement', {
        count: data.value?.meta?.total || 0,
      }, data.value?.meta?.total || 0)
      nextTick(scrollToHighlighted)
    })
    .catch((requestError) => {
      if (current !== requestId) return
      error.value = Object.assign(requestError, {
        message: lookupErrorMessage(requestError, t('admin.backoffice.discount_requests.load_failed')),
      })
    })
    .finally(() => {
      if (current !== requestId) return
      loading.value = false
      fetching.value = false
    })
}


function normalizePage(response) {
  const rows = response?.data || []
  const meta = response?.meta || null
  if (!meta) return response || { data: [], meta: null }

  const currentPage = Number(meta.current_page || 1)
  const perPage = Number(meta.per_page || rows.length || 25)
  const total = Number(meta.total || 0)
  const from = total && rows.length ? (currentPage - 1) * perPage + 1 : 0
  const to = total && rows.length ? from + rows.length - 1 : 0

  return {
    ...response,
    meta: {
      ...meta,
      from,
      to,
    },
  }
}

function applySegment(segment) {
  const isActive = Object.entries(segment.patch).every(
    ([key, value]) => String(filters[key] ?? '') === String(value),
  )

  for (const [key, value] of Object.entries(segment.patch)) {
    filters[key] = isActive ? defaultFilters[key] : value
  }
}

function onRowUpdated(updated) {
  if (data.value?.data) {
    data.value = {
      ...data.value,
      data: data.value.data.map((row) => (row.id === updated.id ? updated : row)),
    }
  }
  load()
}

function scrollToHighlighted() {
  const id = highlightedRequest.value
  if (!id || !import.meta.client) return
  document.getElementById(`discount-request-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
</script>
