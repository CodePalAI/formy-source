<template>
  <section
    data-testid="user-page-activity"
    :aria-label="t('admin.backoffice.users.pages_title')"
  >
    <h3 class="mb-1 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
      {{ t('admin.backoffice.users.pages_title') }}
    </h3>
    <p class="mb-3 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
      {{ t('admin.backoffice.users.pages_help', { days: retentionDays }) }}
    </p>

    <div
      v-if="isLoading"
      class="space-y-2"
      role="status"
      data-testid="user-pages-loading"
    >
      <span class="sr-only">{{ t('admin.backoffice.users.pages_loading') }}</span>
      <USkeleton
        v-for="index in 3"
        :key="index"
        class="h-8 w-full"
      />
    </div>
    <div
      v-else-if="error"
      role="alert"
      class="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950"
      data-testid="user-pages-error"
    >
      <p class="text-sm text-red-800 dark:text-red-200">{{ t('admin.backoffice.users.pages_error') }}</p>
      <UButton
        color="neutral"
        variant="outline"
        size="xs"
        :loading="isFetching"
        @click="refetch()"
      >{{ t('admin.backoffice.list.retry') }}</UButton>
    </div>
    <template v-else>
      <div
        v-if="current"
        class="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950"
        data-testid="user-pages-current"
      >
        <p class="flex items-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          <span
            class="inline-block size-2 shrink-0 rounded-full bg-emerald-500 dark:bg-emerald-400"
            aria-hidden="true"
          />
          {{ t('admin.backoffice.users.current_page') }}
        </p>
        <bdi
          dir="ltr"
          class="mt-1 block break-all font-mono text-sm text-neutral-900 dark:text-neutral-100"
        >{{ current.path }}</bdi>
        <p class="mt-1 flex flex-wrap items-center gap-1 text-xs text-neutral-600 dark:text-neutral-300">
          <span>{{ t('admin.backoffice.users.current_page_since') }}</span>
          <BackofficeTimeAgo :value="current.started_at" />
        </p>
      </div>
      <p
        v-else
        class="mb-3 text-sm text-neutral-500"
        data-testid="user-pages-not-current"
      >{{ t('admin.backoffice.users.no_current_page') }}</p>

      <ol
        v-if="pages.length"
        class="divide-y divide-neutral-100 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
        data-testid="user-pages-history"
      >
        <li
          v-for="page in pages"
          :key="`${page.started_at}-${page.path}`"
          class="flex items-center justify-between gap-3 px-3 py-1.5"
        >
          <bdi
            dir="ltr"
            class="min-w-0 truncate font-mono text-xs text-neutral-800 dark:text-neutral-100"
            :title="page.path"
          >{{ page.path }}</bdi>
          <span class="flex shrink-0 items-center gap-2 text-xs text-neutral-500">
            <BackofficeTimeAgo :value="page.started_at" />
            <bdi
              v-if="duration(page)"
              dir="ltr"
              class="tabular-nums"
              :title="t('admin.backoffice.users.page_duration')"
            >{{ duration(page) }}</bdi>
          </span>
        </li>
      </ol>
      <p
        v-else
        class="rounded-lg border border-dashed border-neutral-200 p-4 text-center text-sm text-neutral-500 dark:border-neutral-800"
        data-testid="user-pages-empty"
      >{{ t('admin.backoffice.users.pages_empty', { days: retentionDays }) }}</p>
    </template>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { useBackofficeUserPages } from '~/composables/query/useBackoffice.js'
import { useBackofficeClock } from '~/composables/useBackofficeClock.js'
import { currentPage } from '~/lib/backoffice/presence.js'
import { journeyDuration } from '~/lib/backoffice/website-journey.js'
import { toDate } from '~/lib/backoffice/time.js'

/**
 * Where a signed-in account is now, and the pages before it.
 *
 * From the page heartbeat (`plugins/page-activity.client.js`): route patterns
 * only, every signed-in account, never an impersonated session. Polled while
 * the inspector is open so the current page stays live.
 */
const props = defineProps({
  userId: { type: [Number, String], required: true },
})

const { t, locale } = useI18n()
const now = useBackofficeClock()

const { data, isLoading, isFetching, error, refetch } = useBackofficeUserPages(computed(() => props.userId))

const retentionDays = computed(() => data.value?.retention_days ?? 30)
const current = computed(() => currentPage({ current_page: data.value?.current }, now.value))
const pages = computed(() => (Array.isArray(data.value?.pages) ? data.value.pages : [])
  .filter((page) => typeof page?.path === 'string' && page.path))

function duration(page) {
  const started = toDate(page.started_at)
  const ended = toDate(page.last_seen_at)
  if (!started || !ended) return null
  const ms = ended.getTime() - started.getTime()
  return ms >= 1000 ? journeyDuration(ms, locale.value) : null
}
</script>
