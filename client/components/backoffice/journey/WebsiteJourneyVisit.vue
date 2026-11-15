<template>
  <article class="rounded-lg border border-neutral-200 dark:border-neutral-800">
    <button
      :id="`website-visit-toggle-${visit.id}`"
      type="button"
      class="w-full rounded-lg p-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
      :class="selected ? 'bg-primary-50/50 dark:bg-primary-950/20' : 'hover:bg-neutral-50 dark:hover:bg-neutral-900'"
      :aria-expanded="selected"
      :aria-controls="`website-visit-${visit.id}`"
      :data-testid="`website-visit-${visit.id}`"
      @click="$emit('select')"
    >
      <span class="flex flex-wrap items-start justify-between gap-2">
        <span class="min-w-0 flex-1">
          <span
            class="block break-words text-sm font-medium"
            dir="auto"
          >{{ label }}</span>
          <bdi
            v-if="path"
            class="mt-0.5 block break-all font-mono text-xs text-neutral-500"
            dir="ltr"
          >{{ path }}</bdi>
        </span>
        <UBadge
          v-if="visit.provenance === 'before_login'"
          color="neutral"
          variant="subtle"
          size="sm"
        >{{ t('admin.backoffice.website_journey.before_login') }}</UBadge>
      </span>
      <span class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
        <time :datetime="visit.started_at">{{ time(visit.started_at) }}</time>
        <span>{{ t('admin.backoffice.website_journey.active') }} <bdi dir="ltr">{{ duration ?? t('admin.backoffice.website_journey.time_unavailable') }}</bdi></span>
        <span>{{ t('admin.backoffice.website_journey.click_count', { count: visit.click_count }) }}</span>
      </span>
      <span
        v-if="!visit.ended"
        class="mt-1 block text-xs text-amber-700 dark:text-amber-300"
      >{{ t('admin.backoffice.website_journey.observed_until', { time: time(visit.observed_at) }) }}</span>
    </button>
    <div
      v-if="selected"
      :id="`website-visit-${visit.id}`"
      class="space-y-3 border-t border-neutral-200 p-3 dark:border-neutral-800"
      role="region"
      :aria-labelledby="`website-visit-toggle-${visit.id}`"
    >
      <p
        v-if="visit.provenance === 'before_login'"
        class="text-xs leading-relaxed text-neutral-500"
      >{{ t('admin.backoffice.website_journey.provenance_note') }}</p>
      <p
        v-if="visit.active_ms === null"
        class="text-xs text-neutral-500"
      >{{ t('admin.backoffice.website_journey.legacy_time') }}</p>
      <h4 class="text-xs font-medium">{{ t('admin.backoffice.website_journey.safe_clicks') }}</h4>
      <ol
        v-if="visit.clicks.length"
        class="max-h-48 space-y-1 overflow-y-auto text-xs"
        tabindex="0"
        :aria-label="t('admin.backoffice.website_journey.safe_clicks')"
      >
        <li
          v-for="click in visit.clicks"
          :key="click.id"
          class="flex items-center justify-between gap-3"
        >
          <span>{{ t(`admin.backoffice.website_journey.click_${click.action}`) }}</span>
          <time
            :datetime="click.at"
            class="text-neutral-500"
          >{{ time(click.at) }}</time>
        </li>
      </ol>
      <p
        v-else
        class="text-xs text-neutral-500"
      >{{ t('admin.backoffice.website_journey.no_clicks') }}</p>
      <p
        v-if="visit.clicks_has_more || visit.click_count > visit.clicks.length"
        role="status"
        class="text-xs text-amber-700 dark:text-amber-300"
      >{{ t('admin.backoffice.website_journey.clicks_truncated', { shown: visit.clicks.length, total: visit.click_count }) }}</p>
      <p
        v-if="visit.has_more"
        role="status"
        class="text-xs text-amber-700 dark:text-amber-300"
      >{{ t('admin.backoffice.website_journey.visit_truncated') }}</p>
      <p
        class="text-xs text-neutral-500"
        :class="{ 'text-amber-700 dark:text-amber-300': ['privacy', 'performance', 'incomplete'].includes(visit.replay_status) }"
      >{{ t(`admin.backoffice.website_journey.replay_${replayStatus}`) }}</p>
      <p
        v-if="visit.replay_segments_has_more"
        class="text-xs text-amber-700 dark:text-amber-300"
      >{{ t('admin.backoffice.website_journey.segments_truncated') }}</p>
      <UButton
        v-if="canWatch"
        size="xs"
        color="primary"
        variant="soft"
        :icon="watchRequested ? 'i-heroicons-x-mark' : 'i-heroicons-play'"
        :aria-expanded="watchRequested"
        :aria-controls="`website-replay-${visit.id}`"
        data-testid="website-journey-watch"
        @click="watchRequested = !watchRequested"
      >{{ t(watchRequested ? 'admin.backoffice.website_journey.close_replay' : 'admin.backoffice.website_journey.watch') }}</UButton>
      <div
        v-if="watchRequested && canWatch"
        :id="`website-replay-${visit.id}`"
      >
        <WebsiteJourneyReplay
          :key="`${userId}-${visit.id}`"
          :user-id="userId"
          :segments="visit.replay_segments"
        />
      </div>
    </div>
  </article>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import { journeyDuration, safeJourneyPath, safeJourneyText } from '~/lib/backoffice/website-journey.js'

const WebsiteJourneyReplay = defineAsyncComponent(() => import('./WebsiteJourneyReplay.vue'))
const props = defineProps({
  userId: { type: [Number, String], required: true },
  visit: { type: Object, required: true },
  selected: { type: Boolean, default: false },
  replayEnabled: { type: Boolean, default: false },
})
defineEmits(['select'])
const { t, locale } = useI18n()
const watchRequested = ref(false)
const path = computed(() => safeJourneyPath(props.visit.path))
const label = computed(() => safeJourneyText(props.visit.form_label)
  || safeJourneyText(props.visit.route) || path.value || t('admin.backoffice.website_journey.page_unknown'))
const duration = computed(() => journeyDuration(props.visit.active_ms, locale.value))
const replayStatus = computed(() => !props.replayEnabled && ['ready', 'recording'].includes(props.visit.replay_status)
  ? 'disabled' : props.visit.replay_status)
const canWatch = computed(() => props.replayEnabled && props.visit.replay_segments.length > 0
  && ['ready', 'incomplete', 'recording'].includes(props.visit.replay_status))

watch(() => [props.selected, props.userId, props.visit.id, props.replayEnabled], () => {
  watchRequested.value = false
}, { flush: 'sync' })

function time(value) {
  return formatDateTime(value, locale.value, { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
</script>
