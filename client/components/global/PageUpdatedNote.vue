<template>
  <component
    :is="tag"
    v-if="day"
    data-testid="page-updated-note"
  >
    {{ lead }} <time :datetime="day">{{ label }}</time>
  </component>
</template>

<script setup>
// The dated "updated" line of a page (docs/seo/geo-peec-audit-2026-11.md, F1):
// a reader and an AI answer can both see how current the page is. Pass the same
// date the page's dateModified carries; with no date it renders nothing.
import { computed } from 'vue'
import { hebrewDayLabel, israelDay } from '~/lib/seo/page-dates.js'

const props = defineProps({
  // 'YYYY-MM-DD' or an ISO timestamp.
  date: { type: String, default: null },
  lead: { type: String, default: 'עודכן לאחרונה:' },
  tag: { type: String, default: 'p' },
})

const day = computed(() => israelDay(props.date))
const label = computed(() => hebrewDayLabel(props.date))
</script>
