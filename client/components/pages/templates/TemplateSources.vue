<template>
  <section
    class="template-sources border-t border-neutral-200 pt-8"
    aria-labelledby="template-sources-heading"
    data-testid="template-sources"
  >
    <h2
      id="template-sources-heading"
      class="text-xl font-bold tracking-tight text-neutral-900 sm:text-2xl"
    >
      מקורות
    </h2>
    <ul class="mt-4 space-y-3">
      <li
        v-for="source in sources"
        :key="source.url"
        class="text-sm leading-6 text-neutral-600 sm:text-base sm:leading-7"
      >
        <a
          :href="source.url"
          target="_blank"
          rel="noopener"
          class="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 t-fast hover:text-brand-800 hover:decoration-brand-500"
        >{{ source.title }}<span class="sr-only"> (נפתח בכרטיסייה חדשה)</span></a>
        <template v-if="source.publisher">
          <span aria-hidden="true"> · </span>{{ source.publisher }}
        </template>
        <template v-if="source.accessed">
          <span aria-hidden="true"> · </span>נבדק ב-<time :datetime="source.accessed">{{ calendarDate(source.accessed) }}</time>
        </template>
      </li>
    </ul>
  </section>
</template>

<script setup>
// The visible "מקורות" list of a template page, from the `sources` of its
// override file (client/data/templates/pages/<slug>.json). The same list is
// the CreativeWork `citation` in the page's structured data, so the page
// cites only what a reader can see and follow.
defineProps({
  sources: { type: Array, required: true },
})

// YYYY-MM-DD as an Israeli calendar date, the same on the server and in every
// browser: the date has no time, so it is never shifted across a time zone.
const dateFormat = new Intl.DateTimeFormat('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
const calendarDate = (value) => {
  const [year, month, day] = String(value).split('-').map(Number)
  return dateFormat.format(new Date(Date.UTC(year, month - 1, day)))
}
</script>
