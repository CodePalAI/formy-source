<template>
  <span
    v-if="!date"
    class="text-neutral-400"
  >{{ emptyText || '—' }}</span>
  <time
    v-else
    :datetime="date.toISOString()"
    :title="absolute"
    :aria-label="`${relative} — ${absolute}`"
    class="whitespace-nowrap"
  >{{ relative }}</time>
</template>

<script setup>
import { computed, unref } from 'vue'
import { formatAbsolute, formatRelative, toDate } from '~/lib/backoffice/time.js'
import { useBackofficeClock } from '~/composables/useBackofficeClock.js'

/**
 * A timestamp rendered as a distance ("לפני 5 שעות"), with the exact moment
 * available on hover and to assistive technology.
 *
 * Nothing is lost by not printing the absolute value: the `title` and the
 * accessible name both carry it, so an operator correlating a row against a
 * log still gets the real timestamp without leaving the table. The text
 * re-renders off a shared ticker (see `useBackofficeClock`) rather than a
 * per-instance timer.
 */
const props = defineProps({
  value: {
    type: [String, Number, Date, null],
    default: null,
  },
  // Rendered instead of a distance when the value is missing. Callers pass a
  // reason ("טרם נצפה"); a bare dash is the fallback.
  emptyText: {
    type: String,
    default: '',
  },
  // Shown in place of "לפני 12 שניות" inside the just-now window. Defaults to
  // the shared console phrasing so no surface can accidentally render the
  // clamped "לפני 0 שניות" a value that arrived between clock ticks produces.
  justNowText: {
    type: String,
    default: '',
  },
})

const { t, locale } = useI18n()

const date = computed(() => toDate(props.value))
const now = useBackofficeClock()

const relative = computed(() => formatRelative(date.value, {
  locale: unref(locale) || 'he',
  now: now.value,
  justNow: props.justNowText || t('admin.backoffice.list.just_now'),
}))

const absolute = computed(() => formatAbsolute(date.value, { locale: unref(locale) || 'he' }))
</script>
