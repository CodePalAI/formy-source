<template>
  <component
    :is="to ? NuxtLink : 'div'"
    :to="to || undefined"
    class="block min-w-0 p-3 sm:p-4"
    :class="to ? 'transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-500' : ''"
  >
    <div class="flex items-start justify-between gap-2">
      <p class="text-xs font-medium text-neutral-500">
        {{ label }}
      </p>
      <UIcon
        :name="icon"
        class="size-4 shrink-0 text-neutral-400"
        aria-hidden="true"
      />
    </div>
    <p
      class="mt-2 truncate font-mono text-xl font-semibold text-neutral-950 dark:text-neutral-50 sm:text-2xl"
      dir="ltr"
      :title="String(formattedValue)"
    >
      {{ formattedValue }}
    </p>
    <p
      v-if="comparisonLabel"
      class="mt-1 flex items-center gap-1 text-xs"
      :class="comparisonClass"
    >
      <UIcon
        v-if="comparisonIcon"
        :name="comparisonIcon"
        class="size-3 shrink-0"
        aria-hidden="true"
      />
      <span class="truncate">{{ comparisonLabel }}</span>
    </p>
    <p
      v-if="hint"
      class="mt-1 truncate text-xs text-neutral-500"
      :title="hint"
    >
      {{ hint }}
    </p>
  </component>
</template>

<script setup>
import { NuxtLink } from '#components'
const props = defineProps({
  label: { type: String, required: true },
  value: { type: [Number, String], required: true },
  icon: { type: String, required: true },
  comparisonLabel: { type: String, default: '' },
  comparisonTone: {
    type: String,
    default: 'neutral',
    validator: (value) => ['positive', 'negative', 'neutral'].includes(value),
  },
  hint: { type: String, default: '' },
  // Optional route: a metric that stands for a list of records links to it.
  to: { type: [String, Object], default: null },
})

const comparisonClass = computed(() => ({
  positive: 'text-emerald-700 dark:text-emerald-400',
  negative: 'text-rose-700 dark:text-rose-400',
  neutral: 'text-neutral-500',
}[props.comparisonTone]))

// Direction must survive greyscale and colour blindness, so it also gets a glyph.
const comparisonIcon = computed(() => ({
  positive: 'i-heroicons-arrow-trending-up',
  negative: 'i-heroicons-arrow-trending-down',
  neutral: '',
}[props.comparisonTone]))

const formattedValue = computed(() =>
  typeof props.value === 'number'
    ? new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1 }).format(props.value)
    : props.value,
)
</script>
