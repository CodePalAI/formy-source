<template>
  <span
    class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
    :class="presentation.classes"
  >
    <UIcon
      :name="presentation.icon"
      class="h-3 w-3"
    />
    {{ $t(`signing.status.${resolved}`) }}
  </span>
</template>

<script setup>
/**
 * Where a routed document stands, at a glance.
 *
 * Each status carries its own icon as well as its own colour. Colour alone
 * fails WCAG, and these are not interchangeable states — "waiting on someone"
 * and "declined" call for completely different action from the owner.
 */
const props = defineProps({
  status: { type: String, default: null },
})

const PRESENTATION = {
  in_progress: {
    icon: 'i-heroicons-clock',
    classes: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
  },
  completed: {
    icon: 'i-heroicons-check-circle',
    classes: 'bg-green-50 text-green-700 ring-1 ring-green-200',
  },
  declined: {
    icon: 'i-heroicons-x-circle',
    classes: 'bg-red-50 text-red-700 ring-1 ring-red-200',
  },
  changes_requested: {
    icon: 'i-heroicons-arrow-uturn-left',
    classes: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200',
  },
  cancelled: {
    icon: 'i-heroicons-no-symbol',
    classes: 'bg-neutral-100 text-neutral-600 ring-1 ring-neutral-200',
  },
  expired: {
    icon: 'i-heroicons-exclamation-circle',
    classes: 'bg-neutral-100 text-neutral-600 ring-1 ring-neutral-200',
  },
}

const resolved = computed(() => (PRESENTATION[props.status] ? props.status : 'cancelled'))
const presentation = computed(() => PRESENTATION[resolved.value])
</script>
