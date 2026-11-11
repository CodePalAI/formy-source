<template>
  <NuxtLink
    :to="entry.to"
    :class="[
      'group flex h-full flex-col rounded-lg border border-ink-100 bg-white t-fast hover:border-brand-200 hover:no-underline hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
      compact ? 'p-4' : 'p-5',
    ]"
  >
    <span :class="['font-bold text-ink-950 group-hover:text-brand-700', compact ? 'text-sm' : 'text-base']">
      {{ entry.title }}
    </span>
    <span
      v-if="entry.summary"
      :class="['mt-1 leading-6 text-ink-600', compact ? 'text-xs' : 'text-sm']"
    >
      {{ entry.summary }}
    </span>
    <span
      v-if="showCategory"
      class="mt-3 text-xs font-semibold text-ink-500"
    >
      {{ entry.guide ? `${entry.category} · מדריך חיבור` : entry.category }}
    </span>
  </NuxtLink>
</template>

<script setup>
// One card on the help hub: an article, or an integration setup guide that
// lives under /integrations.
defineProps({
  // { to, title, summary, category, guide? }
  entry: { type: Object, required: true },
  compact: { type: Boolean, default: false },
  showCategory: { type: Boolean, default: false },
})
</script>
