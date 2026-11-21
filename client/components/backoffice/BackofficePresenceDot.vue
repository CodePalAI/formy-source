<template>
  <span
    role="img"
    :aria-label="label"
    :title="label"
    :data-testid="testId"
    :data-online="online ? 'true' : 'false'"
    class="inline-block size-2 shrink-0 rounded-full"
    :class="online
      ? 'bg-emerald-500 ring-2 ring-emerald-500/20 dark:bg-emerald-400 dark:ring-emerald-400/20'
      : 'bg-neutral-300 dark:bg-neutral-600'"
  />
</template>

<script setup>
import { computed } from 'vue'
import { isOnline } from '~/lib/backoffice/presence.js'
import { useBackofficeClock } from '~/composables/useBackofficeClock.js'

/**
 * Green when somebody is on the site right now, grey when they are not.
 *
 * Read against the shared console clock rather than a value computed on the
 * server, for the reason the API ships timestamps instead of an `is_online`
 * boolean: a boolean is only true at the instant it was serialized, and these
 * rows are on screen for thirty seconds at a time between polls. Ticking off
 * the clock means a dot goes grey on its own when the window lapses, even
 * while auto-refresh is paused or the operator is sitting on a frozen table.
 *
 * Colour is never the only carrier — a bare circle says nothing to a screen
 * reader and little to anyone with a red-green deficiency — so the state is
 * also the accessible name and the hover title.
 */
const props = defineProps({
  // The list row itself: this reads `last_present_at` and `last_seen_at` off
  // it, so callers never have to know which signal wins.
  user: {
    type: Object,
    default: null,
  },
  testId: {
    type: String,
    default: 'presence-dot',
  },
})

const { t } = useI18n()

const now = useBackofficeClock()

const online = computed(() => isOnline(props.user, now.value))

const label = computed(() => (online.value
  ? t('admin.backoffice.users.online')
  : t('admin.backoffice.users.offline')))
</script>
