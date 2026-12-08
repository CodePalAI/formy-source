<template>
  <span class="inline-flex flex-wrap items-center gap-1">
    <UBadge
      v-if="meta"
      :color="meta.color"
      variant="subtle"
      :size="size"
      :icon="meta.icon"
      class="gap-1 font-medium"
      :data-grade="grade"
    >
      {{ t(`studio.grades.${grade}.label`) }}
    </UBadge>
    <UBadge
      v-if="decision"
      :color="decision === 'approved' ? 'primary' : 'neutral'"
      variant="outline"
      :size="size"
      :icon="decisionIcon"
      class="gap-1 font-medium"
      :data-decision="decision"
    >
      {{ t(`studio.grades.decisions.${decision}`) }}
    </UBadge>
  </span>
</template>

<script setup>
/**
 * The QA grade of one document, and — separately — what a person decided.
 *
 * Each grade owns a colour, an icon shape and a word, so "verified" and "to
 * review" stay distinct in grayscale and with the label covered. A decision
 * is drawn as an outline beside the grade rather than replacing it: approving
 * a document that needed review does not make it one that passed review.
 */
import { computed } from 'vue'
import { GRADE_META } from '~/lib/studio/run'

const props = defineProps({
  grade: { type: String, default: null },
  decision: { type: String, default: null },
  size: { type: String, default: 'md' },
})

const { t } = useI18n()

const meta = computed(() => GRADE_META[props.grade] ?? null)
const decisionIcon = computed(() => ({
  approved: 'i-heroicons-check',
  rejected: 'i-heroicons-x-mark',
  rolled_back: 'i-heroicons-arrow-uturn-left',
  skipped: 'i-heroicons-forward',
}[props.decision] ?? undefined))
</script>
