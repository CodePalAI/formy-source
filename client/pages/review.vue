<template>
  <div
    :dir="direction"
    class="review-shell flex flex-col"
    :class="{ 'review-shell--table': onTable }"
    data-testid="review-shell"
  >
    <div class="shrink-0 px-4 pt-4 sm:px-6" :class="onTable ? 'pb-3' : 'mx-auto w-full max-w-6xl pb-4 lg:px-8'">
      <AppBreadcrumbs :items="breadcrumbs" :spaced="false" />
    </div>

    <!--
      Client-only on purpose: whether the checker exists at all depends on the
      current workspace's flag, which arrives from a query. Rendered on the
      server, the gate would answer before the workspace is known.
    -->
    <ClientOnly>
      <div v-if="!ready" class="mx-auto w-full max-w-6xl space-y-4 px-4 py-5 sm:px-6 lg:px-8" aria-busy="true">
        <USkeleton class="h-8 w-56 rounded-lg" />
        <USkeleton class="h-32 w-full rounded-2xl" />
        <USkeleton class="h-72 w-full rounded-2xl" />
      </div>

      <div v-else-if="!enabled" class="px-4 py-10 sm:px-6">
        <ReviewNoAccess :failed="failed" :retrying="accessQuery.isFetching.value" @retry="retry" />
      </div>

      <template v-else>
        <div v-if="paused" class="shrink-0 px-4 sm:px-6" :class="onTable ? 'pb-3' : 'mx-auto w-full max-w-6xl pb-4 lg:px-8'">
          <ReviewPausedNotice :checking="accessQuery.isFetching.value" @refresh="retry" />
        </div>
        <NuxtPage />
      </template>

      <template #fallback>
        <div class="mx-auto w-full max-w-6xl space-y-4 px-4 py-5 sm:px-6 lg:px-8" aria-busy="true">
          <USkeleton class="h-8 w-56 rounded-lg" />
          <USkeleton class="h-32 w-full rounded-2xl" />
          <USkeleton class="h-72 w-full rounded-2xl" />
        </div>
      </template>
    </ClientOnly>
  </div>
</template>

<script setup>
/**
 * "עין שנייה" — the shell around the proposal checker's pages: the gate and
 * the trail. Children add their leaf (the file name) to the trail.
 *
 * The checker is a per-workspace pilot (`review:access` allowlist). Whether this
 * workspace has it is the API's answer (`/review/{workspace}/access`);
 * without it the pages say so calmly instead of erroring. Each child owns its
 * own width: the queue reads as a column, a review is a full-bleed light
 * table that fills the screen. While Studio's power switch is off, new checks
 * wait and a line above every page says so; the rest stays open.
 */
import { computed, onMounted } from 'vue'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'
import ReviewNoAccess from '~/components/review/ReviewNoAccess.vue'
import ReviewPausedNotice from '~/components/review/ReviewPausedNotice.vue'
import { useReviewGate } from '~/composables/review/useReviewGate'

definePageMeta({
  middleware: ['auth'],
  layout: 'dashboard',
})

const { t } = useI18n()
const route = useRoute()
const { direction } = useAppDirection()
const { dashboardCrumb } = useBreadcrumbs()
const childCrumbs = useChildBreadcrumbsState()
const { ready, enabled, paused, failed, retry, query: accessQuery } = useReviewGate()

// The access answer is kept for the session; paused checks are asked about
// again each time the checker is opened, so a switch turned back on shows at once.
onMounted(() => {
  if (paused.value) accessQuery.refetch()
})

const onTable = computed(() => route.name === 'review-id')

const breadcrumbs = computed(() => [
  dashboardCrumb(),
  { label: t('review.title'), to: { name: 'review' }, key: 'review' },
  ...(onTable.value ? (childCrumbs.value?.items ?? []) : []),
])

useOpnSeoMeta({
  title: () => t('review.title'),
  robots: 'noindex, nofollow',
})
</script>

<style>
/* The admin's floating plan switcher repeats the plan the sidebar already names, and on a
   phone it sits on the findings. The checker leaves it out, as the studio does. */
body:has([data-testid='review-shell']) #admin-actions > button {
  display: none;
}
</style>

<style scoped>
/* A review fills the dashboard frame: the light table scrolls inside it, not the page. */
@media (min-width: 768px) {
  .review-shell--table {
    height: calc(100dvh - 2rem);
    overflow: hidden;
    border-radius: inherit;
  }
}
</style>
