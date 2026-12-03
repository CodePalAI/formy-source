<template>
  <section
    class="flex flex-col self-start overflow-hidden rounded-2xl border border-ink-200/70 bg-white"
    :aria-busy="isLoading"
    data-testid="dashboard-activity"
  >
    <header class="flex items-center justify-between gap-2 border-b border-ink-100/80 px-5 py-4">
      <h2 class="flex items-center gap-2 text-base font-semibold text-ink-800">
        <UIcon name="i-heroicons-bell-alert" class="h-4.5 w-4.5 text-brand-500" />
        {{ $t('dashboard.activity.title') }}
      </h2>
    </header>

    <div v-if="isError" class="m-4 rounded-lg border border-red-200 bg-red-50 p-3" role="alert" data-testid="dashboard-activity-error">
      <p class="text-sm text-red-800">{{ $t('dashboard.activity.error') }}</p>
      <UButton
        class="mt-2"
        color="neutral"
        variant="outline"
        size="sm"
        :label="$t('dashboard.forms.retry')"
        :loading="isFetching"
        :disabled="isFetching"
        @click="retryActivity"
      />
    </div>

    <!-- Loading -->
    <div v-if="isLoading" class="flex flex-col gap-3 p-4">
      <div v-for="n in 4" :key="`a-skel-${n}`" class="flex items-center gap-3">
        <USkeleton class="h-8 w-8 rounded-full" />
        <div class="flex-1">
          <USkeleton class="h-3.5 w-3/4" />
          <USkeleton class="mt-1.5 h-3 w-1/3" />
        </div>
      </div>
    </div>

    <!-- Empty -->
    <div v-else-if="!isError && items.length === 0" class="px-5 py-12 text-center">
      <span
        class="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-ink-50 text-ink-300"
        aria-hidden="true"
      >
        <UIcon name="i-heroicons-inbox" class="h-5 w-5" />
      </span>
      <p class="mt-2 text-xs text-ink-500">{{ $t('dashboard.activity.empty') }}</p>
    </div>

    <!-- Feed -->
    <ul v-else-if="items.length" class="flex flex-col divide-y divide-ink-100/60">
      <li v-for="item in items" :key="item.id">
        <NuxtLink
          :to="{ name: 'forms-slug-show-submissions', params: { slug: item.form_slug } }"
          prefetch-on="interaction"
          class="flex items-center gap-3 px-5 py-3.5 t-fast hover:bg-brand-50/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-500"
        >
          <span
            class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"
            aria-hidden="true"
          >
            <UIcon name="i-heroicons-inbox-arrow-down" class="h-4 w-4" />
          </span>
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm text-ink-800">
              <span class="font-medium">{{ item.form_title || $t('dashboard.activity.untitled') }}</span>
            </p>
            <p class="mt-1 text-xs text-ink-500">
              {{ $t('dashboard.activity.new_response') }} · <bdi>{{ activityDate(item) }}</bdi>
            </p>
          </div>
        </NuxtLink>
      </li>
    </ul>

    <footer v-if="hasNextPage && !isFetchNextPageError" class="border-t border-ink-100/80 p-2">
      <UButton
        block
        color="neutral"
        variant="ghost"
        size="sm"
        :label="$t('dashboard.forms.load_more')"
        :loading="isFetchingNextPage"
        :disabled="isFetching"
        @click="fetchNextPage()"
      />
    </footer>
  </section>
</template>

<script setup>
import { toRef } from 'vue'
import { useWorkspaceActivity } from '~/composables/query/useWorkspaceActivity'
import { formatDateTime } from '~/lib/utils.js'

const props = defineProps({
  workspaceId: {
    type: [Number, String, null],
    default: null,
  },
  enabled: { type: Boolean, default: true },
})

const { locale } = useI18n()
const { items, isLoading, isError, isFetching, isFetchNextPageError, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = useWorkspaceActivity(
  toRef(props, 'workspaceId'),
  { enabled: computed(() => props.enabled && !!props.workspaceId) }
)

function retryActivity() {
  if (isFetching.value) return
  if (isFetchNextPageError.value) fetchNextPage()
  else refetch()
}

function activityDate(item) {
  return formatDateTime(item.created_at, locale.value, { dateStyle: 'medium', timeStyle: 'short' }) || item.created_human
}
</script>
