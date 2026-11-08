<template>
  <span
    v-if="page"
    class="flex min-w-0 max-w-56 items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300"
    :title="t('admin.backoffice.users.current_page_title', { path: page.path })"
    :data-testid="testId"
  >
    <Icon
      name="i-heroicons-cursor-arrow-rays"
      class="size-3 shrink-0"
      aria-hidden="true"
    />
    <span class="sr-only">{{ t('admin.backoffice.users.current_page') }}</span>
    <bdi
      dir="ltr"
      class="truncate font-mono"
    >{{ page.path }}</bdi>
  </span>
</template>

<script setup>
import { computed } from 'vue'
import { currentPage } from '~/lib/backoffice/presence.js'
import { useBackofficeClock } from '~/composables/useBackofficeClock.js'

/**
 * The page a signed-in account has open right now, as a route pattern.
 *
 * Renders nothing once the last heartbeat is older than the online window,
 * judged against the shared console clock like the presence dot beside it.
 */
const props = defineProps({
  // The list row (or the inspected account): reads `current_page` off it.
  user: { type: Object, default: null },
  testId: { type: String, default: 'current-page' },
})

const { t } = useI18n()
const now = useBackofficeClock()

const page = computed(() => currentPage(props.user, now.value))
</script>
