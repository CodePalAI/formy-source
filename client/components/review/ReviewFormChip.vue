<template>
  <span class="form-chip" :class="{ 'form-chip--unknown': !parts.known && !processing }" data-testid="review-form-chip">
    <UIcon :name="parts.known ? 'i-heroicons-document-text' : 'i-heroicons-question-mark-circle'" class="h-3.5 w-3.5 shrink-0 text-ink-500" aria-hidden="true" />
    <template v-if="parts.known">
      <span class="truncate">{{ [parts.carrier, parts.product].filter(Boolean).join(' · ') }}</span>
      <span v-if="parts.pages" class="shrink-0 text-ink-500">· {{ t('review.form.pages', { count: parts.pages }, parts.pages) }}</span>
    </template>
    <template v-else-if="processing">
      <span class="text-ink-500">{{ t('review.form.identifying') }}</span>
      <span v-if="parts.pages" class="shrink-0 text-ink-500">· {{ t('review.form.pages', { count: parts.pages }, parts.pages) }}</span>
    </template>
    <span v-else class="truncate">{{ t('review.form.unknown') }}</span>
  </span>
</template>

<script setup>
/**
 * The form as identified: carrier · product · pages. Identified text, never
 * a logo or a guess — a form the check could not name is said to be unknown
 * and checked by the general rules.
 */
import { computed } from 'vue'
import { formParts } from '~/lib/review/format'

const props = defineProps({
  form: { type: Object, default: null },
  pages: { type: Number, default: null },
  processing: { type: Boolean, default: false },
})

const { t } = useI18n()
const parts = computed(() => formParts(props.form, props.pages))
</script>

<style scoped>
.form-chip {
  display: inline-flex;
  max-width: 100%;
  min-width: 0;
  align-items: center;
  gap: 5px;
  border-radius: var(--radius-full);
  background: var(--color-surface-sunken);
  padding: 1px 10px;
  font-size: 0.75rem;
  line-height: 20px;
  color: var(--color-ink-700);
}

.form-chip--unknown {
  background: var(--color-amber-50);
  color: var(--color-amber-800);
}
</style>
