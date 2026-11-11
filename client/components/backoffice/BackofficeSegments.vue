<template>
  <div
    v-if="segments.length"
    class="flex flex-wrap items-center gap-1.5"
    role="group"
    :aria-label="t('admin.backoffice.list.segments_label')"
  >
    <button
      v-for="segment in segments"
      :key="segment.id"
      type="button"
      class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-none"
      :class="isActive(segment)
        ? 'border-primary-500 bg-primary-50 text-primary-700 dark:border-primary-400 dark:bg-primary-950/40 dark:text-primary-300'
        : 'border-neutral-200 text-neutral-600 hover:border-neutral-300 hover:bg-neutral-50 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-800/60'"
      :aria-pressed="isActive(segment)"
      :data-testid="`backoffice-segment-${segment.id}`"
      @click="$emit('apply', segment)"
    >
      <UIcon
        v-if="segment.icon"
        :name="segment.icon"
        class="size-3.5"
        aria-hidden="true"
      />
      {{ segment.label }}
    </button>
  </div>
</template>

<script setup>
/**
 * One-click filter presets.
 *
 * Every tab has a handful of views operators rebuild by hand several times a
 * day — "blocked accounts", "signups that never verified", "subscriptions
 * ending soon". Each is two or three dropdowns away, which is enough friction
 * that people stop checking. A segment is just the saved combination.
 *
 * Active state is derived by comparing the segment's patch against live filter
 * state rather than being stored, so a segment lights up whenever the operator
 * happens to reproduce it by hand, and stops the moment they change anything.
 */
const props = defineProps({
  segments: {
    type: Array,
    default: () => [],
  },
  filters: {
    type: Object,
    required: true,
  },
})

defineEmits(['apply'])

const { t } = useI18n()

function isActive(segment) {
  return Object.entries(segment.patch || {}).every(
    ([key, value]) => String(props.filters[key] ?? '') === String(value),
  )
}
</script>
