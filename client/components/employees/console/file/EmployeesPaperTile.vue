<template>
  <button
    type="button"
    class="emp-paper group relative flex w-full flex-col overflow-hidden rounded-[0.875rem] border bg-white text-start t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
    :class="[
      proposed ? 'border-dashed border-[var(--color-state-review-edge)]' : 'border-ink-200',
      warning ? 'emp-paper--warning' : '',
    ]"
    :aria-label="label"
    :data-page-id="page.id"
    @click="$emit('open')"
  >
    <span class="relative block w-full overflow-hidden bg-ink-50" :style="{ aspectRatio }">
      <img
        v-if="page.thumb_url && !failed"
        :src="page.thumb_url"
        alt=""
        loading="lazy"
        decoding="async"
        class="h-full w-full object-cover object-top t-fast group-hover:scale-[1.015]"
        @error="failed = true"
      >
      <span v-else class="flex h-full w-full items-center justify-center text-ink-300" aria-hidden="true">
        <UIcon name="i-heroicons-document" class="h-6 w-6" />
      </span>
      <span
        v-if="proposed"
        class="absolute start-1.5 top-1.5 rounded-md bg-[var(--color-state-review-surface)] px-1.5 py-0.5 text-xs font-medium text-[var(--color-state-review-ink)] ring-1 ring-inset ring-[var(--color-state-review-edge)]"
      >{{ t('employees.file.proposal') }}</span>
      <span
        v-if="warning"
        class="absolute end-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--color-state-danger)] text-white"
        aria-hidden="true"
      >
        <UIcon name="i-heroicons-exclamation-triangle-20-solid" class="h-3 w-3" />
      </span>
    </span>
    <span v-if="caption" class="block truncate border-t border-ink-100 px-2 py-1.5 text-xs text-ink-600">{{ caption }}</span>
  </button>
</template>

<script setup>
/**
 * A filed page as a paper tile: the 14px corner, a 3px top rule and the
 * page's own proportions. A page Formy filed but nobody confirmed yet wears
 * a dashed edge and a "הצעה" tag; a page with a warning carries a danger dot.
 */
import { computed, ref } from 'vue'

const props = defineProps({
  page: { type: Object, required: true },
  caption: { type: String, default: '' },
  label: { type: String, default: '' },
  proposed: { type: Boolean, default: false },
})

defineEmits(['open'])

const { t } = useI18n()
const failed = ref(false)

const warning = computed(() => (props.page.warnings ?? []).length > 0)
const aspectRatio = computed(() => {
  const width = Number(props.page.width)
  const height = Number(props.page.height)
  if (!width || !height) return '3 / 4'
  // Keep very long or very wide scans from breaking the grid.
  const ratio = Math.min(1.6, Math.max(0.5, width / height))
  return String(ratio)
})
</script>

<style scoped>
.emp-paper::before {
  content: '';
  position: absolute;
  inset-inline: 0;
  top: 0;
  z-index: 1;
  height: 3px;
  background: var(--color-ink-200);
  transition: background-color var(--dur-fast) var(--ease-out);
}

.emp-paper:hover {
  box-shadow: var(--shadow-sm);
}

.emp-paper:hover::before,
.emp-paper:focus-visible::before {
  background: var(--color-brand-500);
}

.emp-paper--warning::before {
  background: var(--color-state-danger);
}

.emp-paper:active {
  transform: scale(0.985);
  transition-duration: 0s;
}

@media (prefers-contrast: more) {
  .emp-paper {
    border-color: var(--color-ink-500);
  }
}
</style>
