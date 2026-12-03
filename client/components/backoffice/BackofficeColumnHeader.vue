<template>
  <button
    type="button"
    class="group -mx-1 flex items-center gap-1 rounded px-1 py-0.5 text-start focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-none"
    :class="isActive ? 'text-neutral-900 dark:text-neutral-100' : 'text-inherit'"
    :aria-label="ariaLabel"
    :data-active="isActive ? 'true' : 'false'"
    data-testid="backoffice-sort-header"
    @click="$emit('sort')"
  >
    <span>{{ label }}</span>
    <UIcon
      :name="icon"
      class="size-3.5 shrink-0 transition-opacity"
      :class="isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-40 group-focus-visible:opacity-40'"
      aria-hidden="true"
    />
  </button>
</template>

<script setup>
import { computed } from 'vue'

/**
 * Clickable column header for the backoffice tables.
 *
 * `<th aria-sort>` is the canonical markup, but `UTable` renders its own header
 * cells and only forwards a class — there is no hook for arbitrary attributes.
 * So the state is carried on the control instead: the accessible name always
 * states how the column is sorted now and what activating it will do, which is
 * the information `aria-sort` would have conveyed.
 */
const props = defineProps({
  label: {
    type: String,
    required: true,
  },
  direction: {
    type: String,
    default: null,
    validator: (value) => value === null || ['asc', 'desc'].includes(value),
  },
  nextDirection: {
    type: String,
    default: null,
  },
})

defineEmits(['sort'])

const { t } = useI18n()

const isActive = computed(() => props.direction !== null)

const icon = computed(() => {
  if (props.direction === 'asc') return 'i-heroicons-bars-arrow-up'
  if (props.direction === 'desc') return 'i-heroicons-bars-arrow-down'
  return 'i-heroicons-arrows-up-down'
})

const ariaLabel = computed(() => {
  const state = props.direction === 'asc'
    ? t('admin.backoffice.list.sorted_asc')
    : (props.direction === 'desc' ? t('admin.backoffice.list.sorted_desc') : t('admin.backoffice.list.sorted_none'))

  const next = props.nextDirection === 'asc'
    ? t('admin.backoffice.list.sort_to_asc')
    : (props.nextDirection === 'desc' ? t('admin.backoffice.list.sort_to_desc') : t('admin.backoffice.list.sort_to_none'))

  return `${props.label}. ${state}. ${next}`
})
</script>
