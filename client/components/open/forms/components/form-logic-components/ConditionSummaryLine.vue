<template>
  <span class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 leading-6">
    <template
      v-for="(part, index) in summary.parts"
      :key="index"
    >
      <span
        v-if="part.kind === 'joiner'"
        class="text-xs font-semibold uppercase text-ink-500"
      >{{ part.text }}</span>
      <span
        v-else-if="part.kind === 'group-start'"
        class="text-ink-500"
      >(</span>
      <span
        v-else-if="part.kind === 'group-end'"
        class="text-ink-500"
      >)</span>
      <span
        v-else
        class="inline-flex max-w-full items-center gap-1 truncate"
      >
        <!--
          A field name and a typed value are author content, so their language
          is unknown here: an email or a number next to Hebrew resolves to the
          RTL paragraph direction and reaches the screen reordered. `dir="auto"`
          picks the direction from each run's own first strong character, the
          same treatment the submission table gives user values.
        -->
        <span
          dir="auto"
          class="max-w-[9rem] truncate rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset"
          :class="part.fieldMissing
            ? 'bg-white text-red-600 ring-red-200'
            : `${chipClass} ring-ink-200`"
        >{{ part.fieldName }}</span>
        <span
          v-if="part.operator"
          class="inline-flex max-w-full items-center truncate"
          :class="part.attachValue ? 'gap-0' : 'gap-1'"
        >
          <span class="text-xs text-ink-600">{{ part.attachValue ? `${part.operator}־` : part.operator }}</span>
          <span
            v-if="part.value"
            dir="auto"
            class="max-w-[9rem] truncate text-xs font-medium text-ink-800"
          >{{ part.value }}</span>
        </span>
        <span
          v-else-if="part.value"
          dir="auto"
          class="max-w-[9rem] truncate text-xs font-medium text-ink-800"
        >{{ part.value }}</span>
      </span>
    </template>
    <span
      v-if="summary.truncated"
      class="text-xs text-ink-500"
    >{{ t('form_logic.summary.more', { count: summary.total - summary.shown }) }}</span>
  </span>
</template>

<script setup>
/**
 * One condition tree, rendered as a readable row of chips.
 *
 * Extracted so the logic editor and the form-wide overview print a condition
 * the same way. The details that make it work — the per-run direction on author
 * content, the truncation that keeps a long value from pushing the operator off
 * the row, the red chip for a field that no longer exists — are precisely the
 * ones a second copy would quietly lose.
 *
 * Display only: it takes an already-built summary from `conditionSummary.js`
 * and never decides what a condition means.
 */
defineProps({
  summary: { type: Object, required: true },
  /** The surface behind the chips, so they stay legible on a tinted card. */
  chipClass: { type: String, default: 'bg-white text-ink-800' },
})

const { t } = useI18n()
</script>
