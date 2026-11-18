<template>
  <section
    :id="id"
    :aria-labelledby="`${id}-title`"
    class="mb-10 rounded-2xl border border-brand-100 bg-brand-50/40 p-5 sm:p-6"
  >
    <h2
      :id="`${id}-title`"
      class="text-lg font-semibold text-ink-900"
    >
      מה השתנה במסמך
    </h2>

    <h3 class="mt-4 text-sm font-semibold text-ink-800">
      בתוקף מ-{{ update.publishedHe }}
    </h3>
    <ul class="mt-2 list-disc ps-6 space-y-1.5 text-sm leading-6 text-ink-700">
      <li
        v-for="item in now"
        :key="item.text"
      >
        <a
          :href="item.to"
          class="text-brand-700 underline underline-offset-4 hover:text-brand-800"
        >{{ item.text }}</a>
      </li>
    </ul>

    <h3 class="mt-4 text-sm font-semibold text-ink-800">
      ייכנס לתוקף ב-{{ update.effectiveHe }}
    </h3>
    <ul class="mt-2 list-disc ps-6 space-y-1.5 text-sm leading-6 text-ink-700">
      <li
        v-for="item in later"
        :key="item.text"
      >
        <a
          :href="item.to"
          class="text-brand-700 underline underline-offset-4 hover:text-brand-800"
        >{{ item.text }}</a>
      </li>
    </ul>

    <p class="mt-4 text-sm leading-6 text-ink-600">
      עד {{ update.effectiveHe }} השינויים האלה עדיין לא חלים. אם אינכם מסכימים להם, אפשר
      לסגור את החשבון לפני המועד.
    </p>
  </section>
</template>

<script setup>
import { LEGAL_UPDATE_2026_10 } from '~/data/legal/legal-update-2026-10.js'

defineProps({
  id: {
    type: String,
    default: 'update-summary',
  },
  now: {
    type: Array,
    required: true,
  },
  later: {
    type: Array,
    required: true,
  },
})

const update = LEGAL_UPDATE_2026_10
</script>
