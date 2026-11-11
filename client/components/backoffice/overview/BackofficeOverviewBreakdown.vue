<template>
  <UCard :ui="{ body: 'p-0 sm:p-0' }">
    <template #header>
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="font-semibold text-neutral-900 dark:text-neutral-100">
          {{ title }}
        </h3>
        <p
          v-if="caption"
          class="text-xs text-neutral-500"
        >
          {{ caption }}
        </p>
      </div>
    </template>

    <ul class="divide-y divide-neutral-100 dark:divide-neutral-800">
      <template v-if="loading">
        <li
          v-for="index in 3"
          :key="`skeleton-${index}`"
          class="flex items-center justify-between gap-3 px-4 py-2.5"
        >
          <USkeleton class="h-4 w-24" />
          <USkeleton class="h-4 w-8" />
        </li>
      </template>

      <li
        v-else-if="unavailable"
        class="px-4 py-3 text-sm text-neutral-500"
        data-testid="overview-breakdown-unavailable"
      >
        {{ t('admin.backoffice.overview.section_unavailable') }}
      </li>

      <li
        v-else-if="!items.length"
        class="px-4 py-3 text-sm text-neutral-500"
      >
        {{ emptyLabel || t('admin.backoffice.overview.empty') }}
      </li>

      <template v-else>
        <li
          v-for="item in items"
          :key="item.key"
          class="group"
        >
          <component
            :is="item.to ? NuxtLink : 'div'"
            :to="item.to || undefined"
            class="flex items-center justify-between gap-3 px-4 py-2.5 text-sm transition"
            :class="item.to
              ? 'hover:bg-neutral-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500 dark:hover:bg-neutral-800/60'
              : ''"
          >
            <span class="min-w-0 truncate text-neutral-700 dark:text-neutral-200">
              {{ item.label }}
            </span>
            <span class="flex shrink-0 items-center gap-2">
              <span
                class="font-mono text-neutral-900 dark:text-neutral-100"
                dir="ltr"
              >{{ formatCount(item.value) }}</span>
              <UIcon
                v-if="item.to"
                name="i-heroicons-arrow-small-left"
                class="size-4 text-neutral-300 transition group-hover:text-primary-500 rtl:rotate-0 ltr:rotate-180"
                aria-hidden="true"
              />
            </span>
          </component>
        </li>
      </template>
    </ul>
  </UCard>
</template>

<script setup>
import { NuxtLink } from '#components'

/**
 * A short, linked "count by category" list — subscription statuses, plan mix.
 * Each row carries the query params the target tab actually accepts, so a
 * number an operator finds interesting is one click from the rows behind it.
 */
defineProps({
  title: {
    type: String,
    required: true,
  },
  caption: {
    type: String,
    default: '',
  },
  // [{ key, label, value, to }]
  items: {
    type: Array,
    default: () => [],
  },
  emptyLabel: {
    type: String,
    default: '',
  },
  loading: {
    type: Boolean,
    default: false,
  },
  unavailable: {
    type: Boolean,
    default: false,
  },
})

const { t } = useI18n()

function formatCount(value) {
  const count = Number(value)
  return Number.isFinite(count) ? new Intl.NumberFormat('he-IL').format(count) : '—'
}
</script>
