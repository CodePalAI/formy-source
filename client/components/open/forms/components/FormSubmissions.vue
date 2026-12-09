<template>
  <div class="w-full" data-testid="form-submissions-page">
    <DashboardLoadingBlock :loading="!form">
      <template #skeleton>
        <div class="overflow-hidden mt-4">
          <div class="bg-neutral-50 border-y border-neutral-200 px-4 py-3">
            <div class="flex gap-4">
              <USkeleton class="h-4 w-32" />
              <USkeleton class="h-4 w-24" />
              <USkeleton class="h-4 w-28" />
              <USkeleton class="h-4 w-20" />
            </div>
          </div>
          <div
            v-for="opacity in rowOpacities"
            :key="opacity"
            class="border-b border-neutral-200 px-4 py-3"
            :class="opacity"
          >
            <div class="flex gap-4 items-center">
              <USkeleton class="h-4 w-32" />
              <USkeleton class="h-4 w-24" />
              <USkeleton class="h-4 w-28" />
              <USkeleton class="h-4 w-20" />
            </div>
          </div>
        </div>
      </template>

      <DashboardErrorState
        v-if="isError"
        class="my-4"
        :title="$t('forms.submissions.load_error')"
        :description="loadError"
        :loading="isFetching"
        data-testid="submissions-load-error"
        @retry="handleRefresh"
      />

      <div v-if="form" class="flex justify-end empty:hidden">
        <SignedQuotaIndicator
          class="mt-3"
          :form="form"
          :workspace="formPlanWorkspace(form, workspace)"
        />
      </div>

      <OpenTable
        v-show="!isError"
        ref="table"
        class="border-b"
        :data="submissions"
        :loading="isLoading || isFetching"
        :form="form"
        :pagination="pagination"
        :error="isError ? loadError : ''"
        @search="handleSearch"
        @filter="handleFilter"
        @page-change="handlePageChange"
        @refresh="handleRefresh"
      />
    </DashboardLoadingBlock>

    <TourOffer
      beside-sidebar
      :show="tourOffered"
      i18n-prefix="forms.submissions.tour.offer"
      test-id="submissions-tour-offer"
      @start="acceptTourOffer"
      @dismiss="dismissTourOffer"
    />
  </div>
</template>

<script setup>
import DashboardLoadingBlock from '~/components/dashboard/states/DashboardLoadingBlock.vue'
import DashboardErrorState from '~/components/dashboard/states/DashboardErrorState.vue'
import OpenTable from '~/components/open/tables/OpenTable.vue'
import TourOffer from '~/components/onboarding/TourOffer.vue'
import { useTourOffer } from '~/composables/useTourOffer.js'
import SignedQuotaIndicator from '~/components/open/forms/components/SignedQuotaIndicator.vue'
import { useFormSubmissions } from '~/composables/query/forms/useFormSubmissions'
import { readableServerMessage } from '~/lib/server-message.js'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'

const props = defineProps({
  form: { type: Object, required: true },
})

const table = ref(null)
const { current: workspace } = useCurrentWorkspace()
const { guard: guardPartialSubmissions } = usePlanFeatureGate('partial_submissions', {
  workspace: () => formPlanWorkspace(props.form, workspace.value),
})

const rowOpacities = [
  'opacity-100', 'opacity-90', 'opacity-80', 'opacity-70', 'opacity-60',
  'opacity-50', 'opacity-40', 'opacity-30', 'opacity-20', 'opacity-10',
]

// Replace all the recordStore logic with this:
const { paginatedList } = useFormSubmissions()
const {
  submissions,
  pagination,
  isLoading,
  isFetching,
  isError,
  error,
  setSearch,
  setStatus,
  setPaymentStatus,
  setPage,
  refetch
} = paginatedList(computed(() => props.form?.id))

const { t } = useI18n()
const loadError = computed(() => readableServerMessage(error.value) || t('forms.submissions.load_failed_hint'))

// Replace existing event handlers:
const handleSearch = (searchTerm) => {
  setSearch(searchTerm)
}

const handleFilter = (filters) => {
  if (filters.status === 'partial' && !guardPartialSubmissions()) return
  if (filters.status) {
    setStatus(filters.status)
  }
  if (filters.payment_status) {
    setPaymentStatus(filters.payment_status)
  }
}

const handlePageChange = (page) => {
  setPage(page)
}

const handleRefresh = () => {
  // Refetch the data with current parameters (page, search, status)
  refetch()
}

// --- Guided tour (offered on the first visit to a form's results screen) ---
//
// Gated on the server-side `submissions_tour_completed_at` flag so it follows
// the user across devices rather than per browser. The tour is offered, not
// started (TourOffer); either answer is written as seen, so the offer never
// comes back. `tourAttempted` guards the watcher against re-firing.
//
// It lives here rather than in the page or in `show.vue` because the shape of
// the tour depends on whether this form has been answered yet, and this is the
// component that knows.
const { startTour } = useSubmissionsTour()
const { data: currentUser } = useAuth().user()
const completeTourMutation = useAuth().completeTour('submissions')
const tourAttempted = ref(false)
const { offered: tourOffered, offer: offerTour, accept: acceptTourOffer, dismiss: dismissTourOffer } = useTourOffer({
  start: () => startTour({
    waitForAnchors: true,
    onFinish: () => completeTourMutation.mutate(),
  }),
  complete: () => completeTourMutation.mutate(),
})

if (import.meta.client) {
  // Declared up front because the watcher is `immediate`: its first run is
  // synchronous, inside the `watch()` call itself, so a `const` assigned from
  // the return value would still be in its temporal dead zone.
  let stopTourWatcher = () => {}
  stopTourWatcher = watch(
    [() => currentUser.value, () => props.form, () => isLoading.value, () => isError.value],
    () => {
      if (tourAttempted.value) return
      if (!currentUser.value || currentUser.value.submissions_tour_completed_at) return
      if (!props.form) return
      // Wait for the responses query to settle. The form's header paints long
      // before the table does, and `waitForAnchors` is satisfied by *any* live
      // anchor — so starting earlier would resolve the itinerary against a
      // half-painted screen and drop the steps that matter.
      if (isLoading.value || isError.value) return

      tourAttempted.value = true
      stopTourWatcher()
      offerTour()
    },
    { immediate: true }
  )

  // If the immediate run already made the offer it could only stop the no-op
  // placeholder, so the real handle is released here instead.
  if (tourAttempted.value) stopTourWatcher()
}


</script>
