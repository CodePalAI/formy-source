<template>
  <section
    class="space-y-4"
    data-testid="website-journey-panel"
    :aria-label="t('admin.backoffice.website_journey.tab')"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div
        class="inline-flex gap-1"
        role="group"
        :aria-label="t('admin.backoffice.website_journey.range')"
      >
        <UButton
          v-for="range in [7, 30, 90]"
          :key="range"
          size="xs"
          :color="days === range ? 'primary' : 'neutral'"
          :variant="days === range ? 'soft' : 'ghost'"
          :aria-pressed="days === range"
          :data-testid="`website-journey-days-${range}`"
          @click="setDays(range)"
        >{{ t('admin.backoffice.website_journey.days', { count: range }) }}</UButton>
      </div>
      <UButton
        size="xs"
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-path"
        :loading="isFetching"
        data-testid="website-journey-refresh"
        @click="refresh"
      >{{ t('admin.backoffice.website_journey.refresh') }}</UButton>
    </div>

    <p class="text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
      {{ t('admin.backoffice.website_journey.coverage') }}
    </p>

    <div
      v-if="isLoading || (!current && !error)"
      class="space-y-3"
      role="status"
      data-testid="website-journey-loading"
    >
      <span class="sr-only">{{ t('admin.backoffice.website_journey.loading') }}</span>
      <USkeleton
        v-for="index in 3"
        :key="index"
        class="h-16 w-full"
      />
    </div>
    <div
      v-else-if="error"
      role="alert"
      class="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950"
      data-testid="website-journey-error"
    >
      <p class="text-sm text-red-800 dark:text-red-200">
        {{ t(error.code === 'invalid_website_journey' ? 'admin.backoffice.website_journey.invalid' : 'admin.backoffice.website_journey.error') }}
      </p>
      <UButton
        color="neutral"
        variant="outline"
        size="xs"
        class="mt-2"
        :loading="isFetching"
        @click="refresh"
      >{{ t('admin.backoffice.list.retry') }}</UButton>
    </div>
    <template v-else-if="current">
      <dl class="grid grid-cols-3 gap-3 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
        <div>
          <dt class="text-xs text-neutral-500">{{ t('admin.backoffice.website_journey.sessions') }}</dt>
          <dd class="mt-1 font-mono text-lg tabular-nums">{{ number(current.meta.summary.sessions) }}</dd>
        </div>
        <div>
          <dt class="text-xs text-neutral-500">{{ t('admin.backoffice.website_journey.page_views') }}</dt>
          <dd class="mt-1 font-mono text-lg tabular-nums">{{ number(current.meta.summary.page_views) }}</dd>
        </div>
        <div>
          <dt class="text-xs text-neutral-500">{{ t('admin.backoffice.website_journey.active_time') }}</dt>
          <dd class="mt-1 font-mono text-lg tabular-nums"><bdi dir="ltr">{{ duration(current.meta.summary.active_ms) }}</bdi></dd>
        </div>
      </dl>
      <p class="flex flex-wrap items-center gap-1 text-xs text-neutral-500">
        <span>{{ t('admin.backoffice.website_journey.read_at') }}</span>
        <BackofficeTimeAgo :value="current.meta.generated_at" />
      </p>

      <p
        v-if="!current.meta.collection_enabled"
        class="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-sm text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300"
        role="status"
        data-testid="website-journey-disabled"
      >{{ t('admin.backoffice.website_journey.disabled') }}</p>
      <p
        v-if="!current.meta.replay_enabled && current.data.length"
        class="text-xs text-neutral-500"
      >{{ t('admin.backoffice.website_journey.replay_disabled') }}</p>
      <p
        v-if="!current.data.length"
        class="rounded-lg border border-dashed border-neutral-200 p-6 text-center text-sm leading-relaxed text-neutral-500 dark:border-neutral-800"
        data-testid="website-journey-empty"
      >{{ t('admin.backoffice.website_journey.empty', { days }) }}</p>

      <div
        v-for="session in current.data"
        :key="session.id"
        class="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800"
      >
        <button
          :id="`website-session-toggle-${session.id}`"
          type="button"
          class="flex w-full items-start gap-2 bg-neutral-50 p-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary-500 dark:bg-neutral-900"
          :aria-expanded="expandedSession === session.id"
          :aria-controls="`website-session-${session.id}`"
          @click="toggleSession(session.id)"
        >
          <Icon
            :name="expandedSession === session.id ? 'i-heroicons-chevron-up' : 'i-heroicons-chevron-down'"
            class="mt-0.5 size-4 shrink-0 text-neutral-500"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">
            <span class="block text-sm font-medium">{{ timestamp(session.started_at) }}</span>
            <span class="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-neutral-500">
              <span>{{ t('admin.backoffice.website_journey.visit_count', { count: number(session.page_count) }) }}</span>
              <bdi dir="ltr">{{ duration(session.active_ms) }}</bdi>
              <span
                v-if="session.device || session.browser"
                dir="auto"
              >{{ [safeJourneyText(session.device), safeJourneyText(session.browser)].filter(Boolean).join(' · ') }}</span>
            </span>
          </span>
        </button>
        <div
          v-if="expandedSession === session.id"
          :id="`website-session-${session.id}`"
          class="space-y-3 p-3"
          role="region"
          :aria-labelledby="`website-session-toggle-${session.id}`"
        >
          <p
            v-if="safeJourneyReferrer(session.referrer)"
            class="break-words text-xs text-neutral-500"
          >
            {{ t('admin.backoffice.website_journey.source') }}
            <bdi>{{ safeJourneyReferrer(session.referrer) }}</bdi>
          </p>
          <p class="text-xs text-neutral-500">{{ t('admin.backoffice.website_journey.oldest_first') }}</p>
          <ol class="space-y-2">
            <li
              v-for="visit in session.visits"
              :key="visit.id"
            >
              <WebsiteJourneyVisit
                :visit="visit"
                :user-id="userId"
                :selected="selectedVisit === visit.id"
                :replay-enabled="current.meta.replay_enabled"
                @select="selectedVisit = selectedVisit === visit.id ? null : visit.id"
              />
            </li>
          </ol>
          <p
            v-if="session.has_more || session.page_count > session.visits.length"
            role="status"
            class="text-xs text-amber-700 dark:text-amber-300"
          >{{ t('admin.backoffice.website_journey.visits_truncated', { shown: number(session.visits.length), total: number(session.page_count) }) }}</p>
        </div>
      </div>

      <p
        v-if="current.meta.has_more"
        class="text-xs text-amber-700 dark:text-amber-300"
        role="status"
      >{{ t('admin.backoffice.website_journey.sessions_truncated') }}</p>
      <nav
        v-if="current.meta.last_page > 1 || page > 1"
        class="flex flex-wrap items-center justify-between gap-2"
        :aria-label="t('admin.backoffice.website_journey.pagination')"
      >
        <UButton
          color="neutral"
          variant="outline"
          size="xs"
          :disabled="page <= 1 || isFetching"
          :icon="backIcon"
          @click="setPage(page - 1)"
        >{{ t('admin.backoffice.website_journey.previous') }}</UButton>
        <span class="text-xs tabular-nums text-neutral-500">
          {{ t('admin.backoffice.website_journey.page', { current: page, total: current.meta.last_page }) }}
        </span>
        <UButton
          color="neutral"
          variant="outline"
          size="xs"
          :disabled="page >= current.meta.last_page || isFetching"
          :trailing-icon="forwardIcon"
          @click="setPage(page + 1)"
        >{{ t('admin.backoffice.website_journey.next') }}</UButton>
      </nav>
    </template>
  </section>
</template>

<script setup>
import { formatAbsolute } from '~/lib/backoffice/time.js'
import { useBackofficeWebsiteJourney } from '~/composables/query/useBackoffice.js'
import { journeyDuration, safeJourneyReferrer, safeJourneyText } from '~/lib/backoffice/website-journey.js'
import WebsiteJourneyVisit from '~/components/backoffice/journey/WebsiteJourneyVisit.vue'

const props = defineProps({
  userId: { type: [Number, String], required: true },
  refreshKey: { type: [Number, String, Date, null], default: null },
})
const { t, locale } = useI18n()
const { backIcon, forwardIcon } = useAppDirection()
const days = ref(30)
const page = ref(1)
const expandedSession = ref(null)
const selectedVisit = ref(null)
const { data, error, isLoading, isFetching, refetch } = useBackofficeWebsiteJourney().list(
  () => props.userId, computed(() => ({ days: days.value, page: page.value })),
)
const current = computed(() => data.value?.userId === props.userId
  && data.value.days === days.value && data.value.meta.current_page === page.value ? data.value : null)

watch(() => props.userId, () => {
  clearSelection()
  page.value = 1
}, { flush: 'sync' })
watch(current, (value) => {
  clearSelection()
  expandedSession.value = value?.data[0]?.id ?? null
}, { immediate: true, flush: 'sync' })
watch(() => props.refreshKey, () => refresh())

function clearSelection() {
  selectedVisit.value = null
  expandedSession.value = null
}
function setDays(value) {
  if (days.value === value) return
  clearSelection()
  page.value = 1
  days.value = value
}
function setPage(value) {
  clearSelection()
  page.value = value
}
function toggleSession(id) {
  selectedVisit.value = null
  expandedSession.value = expandedSession.value === id ? null : id
}
function refresh() {
  clearSelection()
  return refetch()
}
function number(value) {
  return new Intl.NumberFormat(locale.value).format(value)
}
function duration(value) {
  return journeyDuration(value, locale.value)
}
function timestamp(value) {
  return formatAbsolute(value, { locale: locale.value })
}
</script>
