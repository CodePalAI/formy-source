<template>
  <span
    class="emp-badge inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full font-medium ring-1 ring-inset"
    :class="size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs sm:text-sm'"
    :data-tone="tone"
  >
    <UIcon v-if="glyph" :name="glyph" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span v-else class="emp-badge__dot" aria-hidden="true" />
    {{ text }}
  </span>
</template>

<script setup>
/**
 * A state said in words, colour and glyph together (never colour alone):
 * a case's status or a station's state.
 */
import { computed } from 'vue'
import { CASE_TONE, ITEM_TONE } from '~/lib/employees/status'

const props = defineProps({
  status: { type: String, default: null },
  itemState: { type: String, default: null },
  label: { type: String, default: null },
  short: { type: Boolean, default: false },
  size: { type: String, default: 'md' },
})

const { t } = useI18n()

const tone = computed(() => (props.itemState
  ? ITEM_TONE[props.itemState] ?? 'quiet'
  : CASE_TONE[props.status] ?? 'quiet'))

const text = computed(() => {
  if (props.label) return props.label
  if (props.itemState) return t(`employees.item_state.${props.itemState}`)
  if (!props.status) return ''
  return t(`employees.${props.short ? 'status_short' : 'status'}.${props.status}`)
})

const glyph = computed(() => ({
  done: 'i-heroicons-check-16-solid',
  danger: 'i-heroicons-exclamation-circle-16-solid',
  attention: 'i-heroicons-clock-16-solid',
}[tone.value] ?? null))
</script>

<style scoped>
.emp-badge[data-tone='quiet'] {
  background: var(--color-ink-50);
  color: var(--color-ink-700);
  --tw-ring-color: var(--color-ink-200);
}

.emp-badge[data-tone='moving'] {
  background: var(--color-brand-50);
  color: var(--color-brand-700);
  --tw-ring-color: var(--color-brand-100);
}

.emp-badge[data-tone='attention'] {
  background: var(--color-state-review-surface);
  color: var(--color-state-review-ink);
  --tw-ring-color: var(--color-state-review-edge);
}

.emp-badge[data-tone='danger'] {
  background: var(--color-state-danger-surface);
  color: var(--color-state-danger);
  --tw-ring-color: color-mix(in oklab, var(--color-state-danger) 22%, white);
}

.emp-badge[data-tone='done'] {
  background: var(--color-state-done-surface);
  color: var(--color-state-done);
  --tw-ring-color: color-mix(in oklab, var(--color-state-done) 22%, white);
}

.emp-badge__dot {
  inline-size: 6px;
  block-size: 6px;
  border-radius: var(--radius-full);
  background: currentColor;
  opacity: 0.7;
}

.emp-badge[data-tone='quiet'] .emp-badge__dot {
  background: transparent;
  box-shadow: inset 0 0 0 1.5px currentColor;
}

@media (prefers-contrast: more) {
  .emp-badge {
    --tw-ring-color: currentColor;
  }
}
</style>
