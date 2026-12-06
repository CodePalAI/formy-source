<template>
  <section :aria-label="title">
    <div class="mb-3 flex items-center justify-between gap-3">
      <h4 class="text-sm font-semibold text-neutral-800 dark:text-neutral-100">
        {{ title }}
      </h4>
      <span
        v-if="total > 0"
        class="font-mono text-xs text-neutral-500"
        dir="ltr"
      >
        {{ total.toLocaleString('he-IL') }}
      </span>
    </div>

    <ol
      v-if="normalizedItems.length"
      class="space-y-2.5"
    >
      <li
        v-for="item in normalizedItems"
        :key="item.key"
      >
        <component
          :is="item.to ? NuxtLink : 'div'"
          :to="item.to || undefined"
          class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-xs"
          :class="item.to ? 'rounded-sm outline-offset-2 transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-primary-500' : ''"
          :title="item.to && linkHint ? `${item.label} — ${linkHint}` : item.label"
          :aria-label="item.to && linkHint ? `${item.label}: ${item.count} (${item.percent}%) — ${linkHint}` : undefined"
        >
          <span
            class="truncate text-neutral-700 dark:text-neutral-200"
            :dir="item.direction"
          >
            {{ item.label }}
          </span>
          <span
            class="font-mono text-neutral-900 dark:text-neutral-100"
            dir="ltr"
          >
            {{ item.count.toLocaleString('he-IL') }}
            <span class="text-neutral-500">({{ item.percent }}%)</span>
          </span>
          <span
            class="col-span-2 h-1 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800"
            aria-hidden="true"
          >
            <span
              class="block h-full rounded-full bg-primary-500"
              :style="{ width: `${item.percent}%` }"
            />
          </span>
        </component>
      </li>
    </ol>

    <p
      v-else
      class="py-8 text-center text-sm text-neutral-500"
    >
      {{ emptyLabel }}
    </p>
  </section>
</template>

<script setup>
import { NuxtLink } from '#components'
const props = defineProps({
  title: { type: String, required: true },
  items: { type: Array, default: () => [] },
  total: { type: Number, default: 0 },
  emptyLabel: { type: String, default: '' },
  formatKey: { type: Function, default: null },
  // Optional (key, item) => route location. Rows that resolve to a route become
  // links into the tab that can act on them.
  linkFor: { type: Function, default: null },
  linkHint: { type: String, default: '' },
})

const normalizedItems = computed(() => props.items.map((item) => {
  const count = Number(item?.count || 0)
  // A row may carry its own display label — a form title, a workspace name —
  // which no key-to-label function could reconstruct. Keys that stand for
  // themselves (a channel, a UTM medium) keep going through `formatKey`.
  const label = item?.label !== undefined && item?.label !== null && item.label !== ''
    ? String(item.label)
    : (props.formatKey ? props.formatKey(item?.key) : String(item?.key || ''))

  return {
    key: `${item?.key}-${count}`,
    label,
    count,
    // Guarded: a share of the whole can never exceed the whole, whatever the
    // denominator the caller passed in.
    percent: props.total > 0 ? Math.min(100, Math.round((count / props.total) * 100)) : 0,
    direction: label.startsWith('/') || /^https?:/i.test(label) ? 'ltr' : 'auto',
    to: props.linkFor ? props.linkFor(item?.key, item) || null : null,
  }
}))
</script>
